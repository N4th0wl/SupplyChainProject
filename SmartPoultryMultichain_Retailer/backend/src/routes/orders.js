const express = require('express');
const router = express.Router();
const { Order, NotaPenerimaan, Retailer, BlockchainIdentity, sequelize } = require('../models');
const { generateKodeOrder, generateKodeIdentity, generateKodeBlock } = require('../utils/codeGenerator');
const blockchain = require('../utils/blockchain');
const { authMiddleware } = require('../middlewares/auth');
const { getProcessorConnection, getKurirConnection } = require('../config/crossChainDatabase');
const { Sequelize } = require('sequelize');

// GET /api/orders — list all orders for user's retailer
router.get('/', authMiddleware, async (req, res) => {
    try {
        const where = req.user.idRetailer ? { IdRetailer: req.user.idRetailer } : {};
        const orders = await Order.findAll({
            where,
            order: [['CreatedAt', 'DESC']],
        });
        res.json({ data: orders });
    } catch (error) {
        console.error('Get orders error:', error);
        res.status(500).json({ message: 'Gagal mengambil data order.' });
    }
});

// GET /api/orders/processor-info — get single processor info
router.get('/processor-info', authMiddleware, (req, res) => {
    res.json({
        data: {
            namaProcessor: process.env.PROCESSOR_NAME || 'PT Ayam Potong SmartPoultry',
            alamatProcessor: process.env.PROCESSOR_ADDRESS || 'Jl. Industri No. 1, Jakarta',
            kontakProcessor: process.env.PROCESSOR_CONTACT || '',
        }
    });
});

// POST /api/orders — create new order to the single processor
// Note: Processor reads Retailer orders directly from Retailer's DB via GET /api/orders/retailer-orders.
// Do NOT insert Retailer orders into Processor's `orders` table (which is reserved for Farm orders).
router.post('/', authMiddleware, async (req, res) => {
    const t = await sequelize.transaction();
    try {
        const {
            namaProduk, jenisProduk, jumlahPesanan, satuan,
            tanggalDibutuhkan, hargaSatuan, catatan
        } = req.body;

        if (!namaProduk || !jenisProduk || !jumlahPesanan || !tanggalDibutuhkan) {
            await t.rollback();
            return res.status(400).json({ message: 'Data order tidak lengkap.' });
        }

        const parsedJumlah = Number(jumlahPesanan);
        const parsedHarga = hargaSatuan !== undefined && hargaSatuan !== null && hargaSatuan !== '' ? Number(hargaSatuan) : 0;
        if (!Number.isFinite(parsedJumlah) || parsedJumlah <= 0) {
            await t.rollback();
            return res.status(400).json({ message: 'Jumlah pesanan harus lebih besar dari 0.' });
        }
        if (!Number.isFinite(parsedHarga) || parsedHarga < 0) {
            await t.rollback();
            return res.status(400).json({ message: 'Harga satuan tidak boleh negatif.' });
        }

        const namaProcessor = process.env.PROCESSOR_NAME || 'PT Ayam Potong SmartPoultry';
        const alamatProcessor = process.env.PROCESSOR_ADDRESS || 'Jl. Industri No. 1, Jakarta';
        const kontakProcessor = process.env.PROCESSOR_CONTACT || '';

        const kodeOrder = await generateKodeOrder(sequelize, t);
        const totalHarga = parsedJumlah * parsedHarga;
        const tanggalOrder = new Date().toISOString().split('T')[0];

        const order = await Order.create({
            KodeOrder: kodeOrder,
            IdRetailer: req.user.idRetailer,
            NamaProcessor: namaProcessor,
            AlamatProcessor: alamatProcessor,
            KontakProcessor: kontakProcessor,
            NamaProduk: namaProduk,
            JenisProduk: jenisProduk,
            JumlahPesanan: parsedJumlah,
            Satuan: satuan || 'KG',
            TanggalOrder: tanggalOrder,
            TanggalDibutuhkan: tanggalDibutuhkan,
            HargaSatuan: parsedHarga,
            TotalHarga: totalHarga,
            StatusOrder: 'PENDING',
            Catatan: catatan || null,
            DibuatOleh: req.user.id,
        }, { transaction: t });

        await t.commit();
        res.status(201).json({ message: 'Order berhasil dibuat.', data: order });
    } catch (error) {
        await t.rollback();
        console.error('Create order error:', error);
        res.status(500).json({ message: 'Gagal membuat order.' });
    }
});

// PUT /api/orders/:id/terima — mark order as received from Kurir Leg 2, create blockchain
router.put('/:id/terima', authMiddleware, async (req, res) => {
    const t = await sequelize.transaction();
    try {
        const order = await Order.findByPk(req.params.id, { transaction: t, lock: t.LOCK.UPDATE });
        if (!order) {
            await t.rollback();
            return res.status(404).json({ message: 'Order tidak ditemukan.' });
        }
        if (req.user.role !== 'ADMIN' && order.IdRetailer && req.user.idRetailer && order.IdRetailer !== req.user.idRetailer) {
            await t.rollback();
            return res.status(403).json({ message: 'Tidak berhak mengakses order milik retailer lain.' });
        }
        // Prevent duplicate BlockchainIdentity if order was already received
        let identity = await BlockchainIdentity.findOne({
            where: { IdOrder: order.IdOrder },
            transaction: t
        });

        if (!['PENDING', 'CONFIRMED', 'DIPROSES', 'DIKIRIM'].includes(order.StatusOrder) && !(order.StatusOrder === 'DITERIMA' && !identity)) {
            await t.rollback();
            return res.status(400).json({ message: `Order dengan status ${order.StatusOrder} tidak dapat diterima ulang.` });
        }

        let {
            penerimaOrder, jumlahDiterima, kondisiTerima,
            kodePengirimanKurir, kurirLastBlockHash,
            kodeProcessor, kodeOrderProcessor, processorLastBlockHash
        } = req.body;

        const parsedDiterima = jumlahDiterima !== undefined && jumlahDiterima !== null && jumlahDiterima !== ''
            ? Number(jumlahDiterima)
            : Number(order.JumlahPesanan);
        if (!Number.isFinite(parsedDiterima) || parsedDiterima <= 0) {
            await t.rollback();
            return res.status(400).json({ message: 'Jumlah diterima harus lebih besar dari 0.' });
        }

        const tglDiterima = new Date().toISOString().split('T')[0];

        // Auto-resolve Kurir Leg 2 shipment & Processor chain if not passed in body
        if (!kodePengirimanKurir || !kurirLastBlockHash) {
            try {
                const retailer = order.IdRetailer ? await Retailer.findByPk(order.IdRetailer, { transaction: t }) : null;
                const kurirConn = getKurirConnection();
                if (kurirConn) {
                    const [kurirShip] = await kurirConn.query(
                        `SELECT p.KodePengiriman, p.ReferensiEksternal, bi.LatestBlockHash, bi.UpstreamChainHash
                         FROM pengiriman p
                         LEFT JOIN blockchainidentity bi ON p.KodePengiriman = bi.KodePengiriman
                         WHERE p.TipePengiriman = 'PROCESSOR_TO_RETAILER'
                           AND (:kodePengiriman IS NOT NULL AND p.KodePengiriman = :kodePengiriman
                                OR :namaRetailer IS NOT NULL AND p.TujuanPenerima LIKE :retailerLike)
                         ORDER BY p.KodePengiriman DESC LIMIT 1`,
                        {
                            type: Sequelize.QueryTypes.SELECT,
                            replacements: {
                                kodePengiriman: kodePengirimanKurir || null,
                                namaRetailer: retailer?.NamaRetailer || null,
                                retailerLike: `%${retailer?.NamaRetailer || ''}%`
                            }
                        }
                    );
                    if (kurirShip) {
                        if (!kodePengirimanKurir) kodePengirimanKurir = kurirShip.KodePengiriman;
                        if (!kurirLastBlockHash) kurirLastBlockHash = kurirShip.LatestBlockHash || kurirShip.UpstreamChainHash;
                        if (!processorLastBlockHash) processorLastBlockHash = kurirShip.UpstreamChainHash || null;
                    }
                }
            } catch (e) { /* non-fatal */ }
        }

        await order.update({
            StatusOrder: 'DITERIMA',
            PenerimaOrder: penerimaOrder || order.PenerimaOrder || req.user.nama,
            TanggalDiterima: tglDiterima,
            JumlahDiterima: parsedDiterima,
            KondisiTerima: kondisiTerima || order.KondisiTerima || 'Baik',
        }, { transaction: t });

        if (!identity) {
            const kodeIdentity = await generateKodeIdentity(sequelize, t);
            const genesisPrevHash = kurirLastBlockHash || processorLastBlockHash || blockchain.GENESIS_PREV_HASH;
            const genesisHash = blockchain.generateHash(0, genesisPrevHash, 'RECEIVE_FROM_COURIER', {
                kode_order: order.KodeOrder,
                nama_processor: order.NamaProcessor,
                tanggal_diterima: tglDiterima
            }, new Date().toISOString().replace('T', ' ').substring(0, 19), 0);

            identity = await BlockchainIdentity.create({
                KodeIdentity: kodeIdentity,
                IdOrder: order.IdOrder,
                IdRetailer: req.user.idRetailer || order.IdRetailer,
                KodeProcessor: kodeProcessor || null,
                KodeOrderProcessor: kodeOrderProcessor || null,
                ProcessorLastBlockHash: processorLastBlockHash || null,
                KodePengirimanKurir: kodePengirimanKurir || null,
                KurirLastBlockHash: kurirLastBlockHash || null,
                GenesisHash: genesisHash,
                LatestBlockHash: genesisHash,
                TotalBlocks: 0,
                StatusChain: 'ACTIVE',
            }, { transaction: t });

            // Create genesis block (RECEIVE_FROM_COURIER)
            const kodeBlock = await generateKodeBlock(sequelize, t);
            await blockchain.createReceiveFromCourierBlock(sequelize, {
                idIdentity: identity.IdIdentity,
                idOrder: order.IdOrder,
                kodeBlock,
                kodeOrder: order.KodeOrder,
                namaProcessor: order.NamaProcessor,
                namaProduk: order.NamaProduk,
                jumlahDiterima: parsedDiterima,
                penerimaOrder: penerimaOrder || req.user.nama,
                tanggalDiterima: tglDiterima,
                kondisiTerima: kondisiTerima || 'Baik',
                kodePengirimanKurir: kodePengirimanKurir || null,
                kurirLastBlockHash: kurirLastBlockHash || null,
                transaction: t
            });
        }

        await t.commit();
        res.json({ message: 'Order berhasil diterima dari kurir dan blockchain dibuat.', data: order });
    } catch (error) {
        await t.rollback();
        console.error('Terima order error:', error);
        res.status(500).json({ message: 'Gagal menerima order.' });
    }
});

// PUT /api/orders/:id/status — update order status
router.put('/:id/status', authMiddleware, async (req, res) => {
    try {
        const order = await Order.findByPk(req.params.id);
        if (!order) return res.status(404).json({ message: 'Order tidak ditemukan.' });
        if (req.user.role !== 'ADMIN' && order.IdRetailer && req.user.idRetailer && order.IdRetailer !== req.user.idRetailer) {
            return res.status(403).json({ message: 'Tidak berhak mengubah status order milik retailer lain.' });
        }

        const { status } = req.body;
        const validStatuses = ['PENDING', 'CONFIRMED', 'DIPROSES', 'DIKIRIM', 'DITERIMA', 'DITOLAK', 'SELESAI'];
        if (!validStatuses.includes(status)) {
            return res.status(400).json({ message: 'Status order tidak valid.' });
        }
        if (status === 'DITERIMA' && order.StatusOrder !== 'DITERIMA') {
            return res.status(400).json({ message: 'Gunakan endpoint penerimaan order (/terima) untuk mencatat penerimaan dari kurir.' });
        }

        await order.update({ StatusOrder: status });
        res.json({ message: 'Status order diperbarui.', data: order });
    } catch (error) {
        console.error('Update order status error:', error);
        res.status(500).json({ message: 'Gagal memperbarui status.' });
    }
});

module.exports = router;
