const express = require('express');
const { Sequelize } = require('sequelize');
const router = express.Router();
const { Orders, DetailOrder, Supplier, NotaPenerimaan, DetailNotaPenerimaan, MasterObat, Warehouse, StokWarehouse, Perlengkapan, DOC, sequelize } = require('../models');
const { authMiddleware } = require('../middleware/auth');
const { generateKodeOrder, generateKodeDetailOrder, generateKodePenerimaan, generateKodeDetailNota, generateKodeDOC, generateKodeWarehouse, generateKodePerlengkapan } = require('../utils/codeGenerator');
const { getProcessorConnection } = require('../config/crossChainDatabase');

function buildDetailLookupMap(items, tempKeyToKodeMap = {}) {
    const map = {};
    if (Array.isArray(items)) {
        for (const item of items) {
            if (!item || !item.kodeDetailOrder) continue;
            const resolvedKode = tempKeyToKodeMap[item.kodeDetailOrder] || item.kodeDetailOrder;
            map[resolvedKode] = item;
        }
    }
    return map;
}

async function processOrderReceipt({
    order,
    orderDetails,
    kodePeternakan,
    selectedWarehouse,
    namaPenerima,
    docDetailsMap,
    obatDetailsMap,
    defaultReceiverName,
    transaction
}) {
    const kodePenerimaan = await generateKodePenerimaan(sequelize, transaction);
    const receiverName = String(namaPenerima || defaultReceiverName || 'SYSTEM').trim().slice(0, 30) || 'SYSTEM';

    await NotaPenerimaan.create({
        KodePenerimaan: kodePenerimaan,
        KodeOrder: order.KodeOrder,
        TanggalPenerimaan: new Date(),
        NamaPenerima: receiverName
    }, { transaction });

    if (!orderDetails || orderDetails.length === 0) return;

    let warehouse;
    if (selectedWarehouse) {
        warehouse = await Warehouse.findOne({
            where: { KodeWarehouse: selectedWarehouse, KodePeternakan: kodePeternakan },
            transaction
        });
    }
    if (!warehouse) {
        warehouse = await Warehouse.findOne({
            where: { KodePeternakan: kodePeternakan },
            transaction
        });
    }

    if (!warehouse) {
        const kodeWarehouse = await generateKodeWarehouse(sequelize, transaction);
        warehouse = await Warehouse.create({
            KodeWarehouse: kodeWarehouse,
            KodePeternakan: kodePeternakan,
            LokasiWarehouse: 'Warehouse Utama'
        }, { transaction });
    }

    if (!warehouse.KodeWarehouse) {
        const kodeWarehouse = await generateKodeWarehouse(sequelize, transaction);
        await warehouse.update({ KodeWarehouse: kodeWarehouse }, { transaction });
    }

    for (const detail of orderDetails) {
        const kodeDetailNota = await generateKodeDetailNota(sequelize, transaction);
        const namaBarang = String(detail.NamaBarang || 'Item').trim();

        await DetailNotaPenerimaan.create({
            KodeDetailNota: kodeDetailNota,
            KodePenerimaan: kodePenerimaan,
            JenisBarang: detail.JenisBarang,
            NamaBarang: namaBarang,
            Jumlah: detail.JumlahBarang
        }, { transaction });

        if (detail.JenisBarang === 'PERLENGKAPAN') {
            let perlengkapan = await Perlengkapan.findOne({
                where: {
                    KodePeternakan: kodePeternakan,
                    [Sequelize.Op.and]: Sequelize.where(
                        Sequelize.fn('LOWER', Sequelize.col('NamaPerlengkapan')),
                        Sequelize.fn('LOWER', namaBarang)
                    )
                },
                transaction
            });

            if (!perlengkapan) {
                const newKode = await generateKodePerlengkapan(sequelize, transaction);
                const namaLower = namaBarang.toLowerCase();
                let kategori = 'PERALATAN';
                if (namaLower.includes('pakan') || namaLower.includes('feed') || namaLower.includes('starter') || namaLower.includes('finisher') || namaLower.includes('grower')) {
                    kategori = 'PAKAN';
                } else if (
                    namaLower.includes('obat') || namaLower.includes('vitamin') || namaLower.includes('vaksin') ||
                    namaLower.includes('antibiotik') || namaLower.includes('suplemen') || namaLower.includes('probiotik') ||
                    namaLower.includes('desinfektan') || namaLower.includes('antiparasit')
                ) {
                    kategori = 'OBAT';
                }
                perlengkapan = await Perlengkapan.create({
                    KodePerlengkapan: newKode,
                    KodePeternakan: kodePeternakan,
                    NamaPerlengkapan: namaBarang,
                    KategoriPerlengkapan: kategori,
                    Satuan: kategori === 'PAKAN' ? 'kg' : 'unit'
                }, { transaction });
            }

            const kodeItem = perlengkapan.KodePerlengkapan;

            const existingStock = await StokWarehouse.findOne({
                where: {
                    KodeWarehouse: warehouse.KodeWarehouse,
                    KodePerlengkapan: kodeItem
                },
                lock: transaction.LOCK.UPDATE,
                transaction
            });

            if (existingStock) {
                await existingStock.increment('Jumlah', { by: detail.JumlahBarang, transaction });
            } else {
                await StokWarehouse.create({
                    KodeWarehouse: warehouse.KodeWarehouse,
                    KodePerlengkapan: kodeItem,
                    Jumlah: detail.JumlahBarang,
                    TanggalMasukPerlengkapan: new Date()
                }, { transaction });
            }

            if (perlengkapan.KategoriPerlengkapan === 'OBAT') {
                const obatDetail = obatDetailsMap[detail.KodeDetailOrder] || {};
                const existingObat = await MasterObat.findOne({
                    where: { KodePerlengkapan: kodeItem, KodePeternakan: kodePeternakan },
                    transaction
                });

                if (!existingObat) {
                    await MasterObat.create({
                        KodePerlengkapan: kodeItem,
                        KodePeternakan: kodePeternakan,
                        JenisObat: obatDetail.jenisObat || 'Lainnya',
                        Dosis: obatDetail.dosis || '-',
                        TanggalKadaluarsa: obatDetail.tanggalKadaluarsa || new Date(),
                        HargaObat: detail.HargaSatuan || 0
                    }, { transaction });
                } else if (obatDetail.jenisObat || obatDetail.dosis || obatDetail.tanggalKadaluarsa) {
                    await existingObat.update({
                        JenisObat: obatDetail.jenisObat || existingObat.JenisObat,
                        Dosis: obatDetail.dosis || existingObat.Dosis,
                        TanggalKadaluarsa: obatDetail.tanggalKadaluarsa || existingObat.TanggalKadaluarsa,
                        HargaObat: detail.HargaSatuan || existingObat.HargaObat
                    }, { transaction });
                }
            }
        }

        if (detail.JenisBarang === 'DOC') {
            const kodeDOC = await generateKodeDOC(sequelize, transaction);
            const docDetail = docDetailsMap[detail.KodeDetailOrder] || {};

            const parsedDiterima = docDetail.jumlahDiterima !== undefined && docDetail.jumlahDiterima !== ''
                ? parseInt(docDetail.jumlahDiterima, 10)
                : NaN;
            const jumlahDiterima = !Number.isNaN(parsedDiterima) ? parsedDiterima : detail.JumlahBarang;

            const parsedMati = docDetail.jumlahMatiPraKandang !== undefined && docDetail.jumlahMatiPraKandang !== ''
                ? parseInt(docDetail.jumlahMatiPraKandang, 10)
                : 0;
            const jumlahMati = !Number.isNaN(parsedMati) && parsedMati >= 0 ? parsedMati : 0;

            await DOC.create({
                KodeDOC: kodeDOC,
                KodePenerimaan: kodePenerimaan,
                BrandDOC: docDetail.brandDOC || namaBarang || null,
                TipeAyam: docDetail.tipeAyam || null,
                JumlahDipesan: detail.JumlahBarang,
                JumlahDiterima: jumlahDiterima,
                JumlahMatiPraKandang: jumlahMati,
                KondisiAwal: docDetail.kondisiAwal || null
            }, { transaction });
        }
    }
}

// Apply auth middleware to all routes
router.use(authMiddleware);

// =====================================================
// PESANAN DARI PROCESSOR (CROSS-DB) — MUST BE BEFORE /:id
// =====================================================

// GET /api/orders/processor-orders - Fetch incoming orders from Processor database
router.get('/processor-orders', async (req, res) => {
    try {
        const procConn = getProcessorConnection();
        const kodePeternakan = req.user.kodePeternakan;
        console.log('--- GET /processor-orders ---');
        console.log('kodePeternakan from token:', kodePeternakan);

        const query = `SELECT o.IdOrder, o.KodeOrder, o.KodePeternakan, o.NamaPeternakan, o.AlamatPeternakan,
                    o.KontakPeternakan, o.JenisAyam, o.JumlahPesanan, o.Satuan,
                    o.TanggalOrder, o.TanggalDibutuhkan, o.HargaSatuan, o.TotalHarga,
                    o.StatusOrder, o.Catatan, o.CreatedAt,
                    p.NamaProcessor
             FROM orders o
             LEFT JOIN processor p ON o.IdProcessor = p.IdProcessor
             WHERE o.KodePeternakan = :kodePeternakan
             ORDER BY o.CreatedAt DESC`;
        
        console.log('Executing query with param:', { kodePeternakan: String(kodePeternakan) });
        const orders = await procConn.query(query, { type: Sequelize.QueryTypes.SELECT, replacements: { kodePeternakan: String(kodePeternakan) } });
        console.log('Orders found:', orders.length);
        res.json({ success: true, data: orders });
    } catch (error) {
        console.error('Get processor orders error:', error);
        res.status(500).json({ success: false, error: 'Gagal mengambil data pesanan dari Processor.' });
    }
});

// PUT /api/orders/processor-orders/:id/confirm - Confirm a processor order
router.put('/processor-orders/:id/confirm', async (req, res) => {
    try {
        const procConn = getProcessorConnection();
        const { id } = req.params;
        const kodePeternakan = String(req.user.kodePeternakan);

        // Update the order status in the Processor database (verify ownership)
        const [, affectedRows] = await procConn.query(
            `UPDATE orders SET StatusOrder = 'CONFIRMED', UpdatedAt = NOW() WHERE IdOrder = :id AND KodePeternakan = :kodePeternakan AND StatusOrder = 'PENDING'`,
            { replacements: { id, kodePeternakan }, type: Sequelize.QueryTypes.UPDATE }
        );

        if (!affectedRows) {
            return res.status(404).json({ success: false, error: 'Pesanan tidak ditemukan atau status sudah berubah.' });
        }

        res.json({ success: true, message: 'Pesanan berhasil dikonfirmasi. Status diubah ke CONFIRMED.' });
    } catch (error) {
        console.error('Confirm processor order error:', error);
        res.status(500).json({ success: false, error: 'Gagal mengkonfirmasi pesanan.' });
    }
});

// PUT /api/orders/processor-orders/:id/ship - Mark a processor order as DIKIRIM
router.put('/processor-orders/:id/ship', async (req, res) => {
    try {
        const procConn = getProcessorConnection();
        const { id } = req.params;
        const kodePeternakan = String(req.user.kodePeternakan);

        // Update the order status in the Processor database to DIKIRIM (verify ownership)
        const [, affectedRows] = await procConn.query(
            `UPDATE orders SET StatusOrder = 'DIKIRIM', UpdatedAt = NOW() WHERE IdOrder = :id AND KodePeternakan = :kodePeternakan AND StatusOrder = 'CONFIRMED'`,
            { replacements: { id, kodePeternakan }, type: Sequelize.QueryTypes.UPDATE }
        );

        if (!affectedRows) {
            return res.status(404).json({ success: false, error: 'Pesanan tidak ditemukan atau status belum dikonfirmasi.' });
        }

        res.json({ success: true, message: 'Pesanan ditandai sebagai DIKIRIM.' });
    } catch (error) {
        console.error('Ship processor order error:', error);
        res.status(500).json({ success: false, error: 'Gagal mengupdate status pengiriman.' });
    }
});

// =====================================================
// NOTA PENERIMAAN ROUTES (MUST BE BEFORE /:id)
// =====================================================

// GET /api/orders/nota-penerimaan/all - Get all nota penerimaan
router.get('/nota-penerimaan/all', async (req, res) => {
    try {
        const kodePeternakan = req.user.kodePeternakan;

        const notaPenerimaan = await sequelize.query(`
            SELECT np.KodePenerimaan, np.KodeOrder, 
                   np.TanggalPenerimaan, np.NamaPenerima,
                   o.TanggalOrder, o.StatusOrder,
                   s.NamaSupplier, s.KontakSupplier
            FROM notapenerimaan np
            JOIN orders o ON np.KodeOrder = o.KodeOrder
            JOIN supplier s ON o.KodeSupplier = s.KodeSupplier
            WHERE o.KodePeternakan = :kodePeternakan
            ORDER BY np.TanggalPenerimaan DESC
        `, {
            replacements: { kodePeternakan },
            type: sequelize.QueryTypes.SELECT
        });

        res.json({ success: true, data: notaPenerimaan });
    } catch (error) {
        console.error('Get nota penerimaan error:', error);
        res.status(500).json({ success: false, error: 'Failed to get nota penerimaan' });
    }
});

// GET /api/orders/nota-penerimaan/:id - Get single nota with details
router.get('/nota-penerimaan/:id', async (req, res) => {
    try {
        const kodePeternakan = req.user.kodePeternakan;
        const { id } = req.params;

        const [nota] = await sequelize.query(`
            SELECT np.KodePenerimaan, np.KodeOrder, 
                   np.TanggalPenerimaan, np.NamaPenerima,
                   o.TanggalOrder, s.NamaSupplier, s.KontakSupplier
            FROM notapenerimaan np
            JOIN orders o ON np.KodeOrder = o.KodeOrder
            JOIN supplier s ON o.KodeSupplier = s.KodeSupplier
            WHERE np.KodePenerimaan = :id AND o.KodePeternakan = :kodePeternakan
        `, {
            replacements: { id, kodePeternakan },
            type: sequelize.QueryTypes.SELECT
        });

        if (!nota) {
            return res.status(404).json({ success: false, error: 'Nota penerimaan not found' });
        }

        const details = await sequelize.query(`
            SELECT dnp.KodeDetailNota, dnp.JenisBarang, dnp.NamaBarang, dnp.Jumlah
            FROM detailnotapenerimaan dnp
            WHERE dnp.KodePenerimaan = :id
        `, {
            replacements: { id },
            type: sequelize.QueryTypes.SELECT
        });

        res.json({ success: true, data: { ...nota, details } });
    } catch (error) {
        console.error('Get nota detail error:', error);
        res.status(500).json({ success: false, error: 'Failed to get nota detail' });
    }
});

// =====================================================
// ORDER ROUTES
// =====================================================

// GET /api/orders - Get all orders for user's peternakan
router.get('/', async (req, res) => {
    try {
        const orders = await Orders.findAll({
            where: { KodePeternakan: req.user.kodePeternakan },
            include: [
                { model: Supplier, attributes: ['NamaSupplier', 'KontakSupplier'] },
                { model: DetailOrder }
            ],
            order: [['TanggalOrder', 'DESC']]
        });

        res.json(orders);
    } catch (error) {
        console.error('Get orders error:', error);
        res.status(500).json({ error: 'Failed to get orders' });
    }
});

// GET /api/orders/:id - Get single order
router.get('/:id', async (req, res) => {
    try {
        const order = await Orders.findOne({
            where: {
                KodeOrder: req.params.id,
                KodePeternakan: req.user.kodePeternakan
            },
            include: [
                { model: Supplier },
                { model: DetailOrder }
            ]
        });

        if (!order) {
            return res.status(404).json({ error: 'Order not found' });
        }

        res.json(order);
    } catch (error) {
        console.error('Get order error:', error);
        res.status(500).json({ error: 'Failed to get order' });
    }
});

// POST /api/orders - Create new order
// POST /api/orders - Create new order
router.post('/', async (req, res) => {
    let transaction;
    try {
        transaction = await sequelize.transaction();
        const { kodeSupplier, tanggalOrder, statusOrder, kodeWarehouse: selectedWarehouse, namaPenerima, details, docDetails, obatDetails } = req.body;
        const kodePeternakan = req.user.kodePeternakan;

        if (!kodeSupplier || !tanggalOrder) {
            await transaction.rollback();
            return res.status(400).json({ error: 'Supplier and date required' });
        }

        // Verify supplier belongs to this peternakan
        const supplier = await Supplier.findOne({
            where: { KodeSupplier: kodeSupplier, KodePeternakan: kodePeternakan },
            transaction
        });

        if (!supplier) {
            await transaction.rollback();
            return res.status(403).json({ error: 'Supplier not found or unauthorized' });
        }

        const initialStatus = statusOrder || 'PROSES';
        if (details && Array.isArray(details)) {
            for (const detail of details) {
                const jenis = detail.jenisBarang;
                const nama = detail.namaBarang ? String(detail.namaBarang).trim() : '';
                const qty = parseInt(detail.jumlahBarang, 10);
                const harga = Number(detail.hargaSatuan);
                if (!['DOC', 'PERLENGKAPAN'].includes(jenis) || !nama || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(harga) || harga < 0) {
                    await transaction.rollback();
                    return res.status(400).json({ error: 'Detail order tidak valid (jenis, nama barang, jumlah > 0, dan harga >= 0 wajib valid)' });
                }
            }
        }

        // Generate KodeOrder using application code generator
        const kodeOrder = await generateKodeOrder(sequelize, transaction);

        const order = await Orders.create({
            KodeOrder: kodeOrder,
            KodePeternakan: kodePeternakan,
            KodeSupplier: kodeSupplier,
            TanggalOrder: tanggalOrder,
            StatusOrder: initialStatus
        }, { transaction });

        // Create detail orders if provided
        const createdDetails = [];
        const tempKeyToKodeMap = {};
        if (details && Array.isArray(details)) {
            for (const detail of details) {
                const kodeDetailOrder = await generateKodeDetailOrder(sequelize, transaction);
                if (detail.tempKey) {
                    tempKeyToKodeMap[detail.tempKey] = kodeDetailOrder;
                }

                const createdDetail = await DetailOrder.create({
                    KodeDetailOrder: kodeDetailOrder,
                    KodeOrder: order.KodeOrder,
                    JenisBarang: detail.jenisBarang,
                    NamaBarang: String(detail.namaBarang).trim(),
                    JumlahBarang: parseInt(detail.jumlahBarang, 10),
                    HargaSatuan: Number(detail.hargaSatuan)
                }, { transaction });
                createdDetails.push(createdDetail);
            }
        }

        if (initialStatus === 'SUDAH DITERIMA') {
            await processOrderReceipt({
                order,
                orderDetails: createdDetails,
                kodePeternakan,
                selectedWarehouse,
                namaPenerima,
                docDetailsMap: buildDetailLookupMap(docDetails, tempKeyToKodeMap),
                obatDetailsMap: buildDetailLookupMap(obatDetails, tempKeyToKodeMap),
                defaultReceiverName: req.user.nama || req.user.email,
                transaction
            });
        }

        await transaction.commit();

        // Fetch complete order with details
        const completeOrder = await Orders.findByPk(order.KodeOrder, {
            include: [{ model: DetailOrder }]
        });

        res.status(201).json(completeOrder);
    } catch (error) {
        if (transaction) await transaction.rollback();
        console.error('Create order error:', error);
        res.status(500).json({ error: 'Failed to create order', details: error.message });
    }
});

// PUT /api/orders/:id - Update order
router.put('/:id', async (req, res) => {
    let transaction;
    try {
        transaction = await sequelize.transaction();
        const { tanggalOrder, statusOrder, kodeWarehouse: selectedWarehouse, namaPenerima, docDetails, obatDetails } = req.body;
        const kodePeternakan = req.user.kodePeternakan;

        const order = await Orders.findOne({
            where: {
                KodeOrder: req.params.id,
                KodePeternakan: kodePeternakan
            },
            include: [{ model: DetailOrder }],
            transaction
        });

        if (!order) {
            await transaction.rollback();
            return res.status(404).json({ error: 'Order not found' });
        }

        const oldStatus = order.StatusOrder;
        if (oldStatus === 'SUDAH DITERIMA' && statusOrder && statusOrder !== 'SUDAH DITERIMA') {
            await transaction.rollback();
            return res.status(400).json({ error: 'Order yang sudah diterima tidak dapat dikembalikan ke status sebelumnya' });
        }

        await order.update({
            TanggalOrder: tanggalOrder || order.TanggalOrder,
            StatusOrder: statusOrder || order.StatusOrder
        }, { transaction });

        // LOGIC: If status changed to SUDAH DITERIMA, trigger automation
        if (oldStatus !== 'SUDAH DITERIMA' && statusOrder === 'SUDAH DITERIMA') {
            await processOrderReceipt({
                order,
                orderDetails: order.DetailOrders,
                kodePeternakan,
                selectedWarehouse,
                namaPenerima,
                docDetailsMap: buildDetailLookupMap(docDetails),
                obatDetailsMap: buildDetailLookupMap(obatDetails),
                defaultReceiverName: req.user.nama || req.user.email,
                transaction
            });
        }

        await transaction.commit();
        res.json(order);
    } catch (error) {
        if (transaction) await transaction.rollback();
        console.error('Update order error:', error);
        res.status(500).json({ error: 'Failed to update order', details: error.message });
    }
});

// DELETE /api/orders/:id - Delete order
router.delete('/:id', async (req, res) => {
    let transaction;
    try {
        transaction = await sequelize.transaction();
        const order = await Orders.findOne({
            where: {
                KodeOrder: req.params.id,
                KodePeternakan: req.user.kodePeternakan
            },
            transaction
        });

        if (!order) {
            await transaction.rollback();
            return res.status(404).json({ error: 'Order not found' });
        }

        const existingNota = await NotaPenerimaan.findOne({
            where: { KodeOrder: order.KodeOrder },
            transaction
        });
        if (existingNota) {
            await transaction.rollback();
            return res.status(400).json({ error: 'Order yang sudah memiliki nota penerimaan tidak dapat dihapus' });
        }

        // Delete related detail orders first
        await DetailOrder.destroy({ where: { KodeOrder: order.KodeOrder }, transaction });
        await order.destroy({ transaction });

        await transaction.commit();
        res.json({ message: 'Order deleted successfully' });
    } catch (error) {
        if (transaction) await transaction.rollback();
        console.error('Delete order error:', error);
        if (error.name === 'SequelizeForeignKeyConstraintError') {
            return res.status(400).json({ error: 'Order tidak dapat dihapus karena masih memiliki data terkait' });
        }
        res.status(500).json({ error: 'Failed to delete order' });
    }
});

module.exports = router;
