const express = require('express');
const router = express.Router();
const { NotaPenerimaan, Order, Retailer, BlockchainIdentity, sequelize } = require('../models');
const { generateKodeNotaPenerimaan, generateKodeBlock } = require('../utils/codeGenerator');
const blockchain = require('../utils/blockchain');
const { getKurirConnection, getProcessorConnection } = require('../config/crossChainDatabase');
const { authMiddleware } = require('../middlewares/auth');
const { Sequelize } = require('sequelize');

// GET /api/nota-penerimaan
router.get('/', authMiddleware, async (req, res) => {
    try {
        // Auto-sync completed deliveries from Kurir Leg 2 scoped to this Retailer
        try {
            const kurirConn = getKurirConnection();
            if (kurirConn) {
                const retailer = req.user.idRetailer ? await Retailer.findByPk(req.user.idRetailer) : null;
                const retailerName = retailer ? retailer.NamaRetailer : null;

                const completedDeliveries = await kurirConn.query(`
                    SELECT p.KodePengiriman, p.UpstreamCycleId, p.ReferensiEksternal, p.AsalPengirim, p.TujuanPenerima,
                           n.NamaPenerima, n.TanggalSampai, n.KondisiBarang, n.Keterangan,
                           bi.LatestBlockHash AS KurirLastBlockHash,
                           bi.UpstreamChainHash AS ProcessorLastBlockHash
                    FROM pengiriman p
                    JOIN notapengirimankurir n ON p.KodePengiriman = n.KodePengiriman
                    LEFT JOIN blockchainidentity bi ON p.KodePengiriman = bi.KodePengiriman
                    WHERE p.TipePengiriman = 'PROCESSOR_TO_RETAILER' 
                      AND p.StatusPengiriman IN ('TERKIRIM', 'SELESAI')
                `, { type: Sequelize.QueryTypes.SELECT });

                for (const delivery of completedDeliveries) {
                    // If user is scoped to a specific retailer, ensure the delivery matches this retailer's name
                    if (retailerName && delivery.TujuanPenerima && !delivery.TujuanPenerima.toLowerCase().includes(retailerName.toLowerCase())) {
                        continue;
                    }

                    const existing = await NotaPenerimaan.findOne({ 
                        where: { KodeNotaPengirimanProcessor: delivery.KodePengiriman } 
                    });

                    if (!existing) {
                        const { Op } = require('sequelize');
                        const baseWhere = {
                            StatusOrder: { [Op.in]: ['PENDING', 'CONFIRMED', 'DIPROSES', 'DIKIRIM', 'DITERIMA'] },
                            IdOrder: { [Op.notIn]: Sequelize.literal('(SELECT IdOrder FROM nota_penerimaan)') }
                        };
                        if (req.user.idRetailer) {
                            baseWhere.IdRetailer = req.user.idRetailer;
                        }

                        let order = null;
                        if (delivery.AsalPengirim) {
                            order = await Order.findOne({
                                where: { ...baseWhere, NamaProcessor: delivery.AsalPengirim },
                                order: [['CreatedAt', 'ASC']]
                            });
                        }
                        if (!order) {
                            order = await Order.findOne({
                                where: baseWhere,
                                order: [['CreatedAt', 'ASC']]
                            });
                        }

                        if (order) {
                            const t = await sequelize.transaction();
                            try {
                                const { generateKodeIdentity } = require('../utils/codeGenerator');
                                const kodeNota = await generateKodeNotaPenerimaan(sequelize, t);
                                
                                let kondisi = 'BAIK';
                                let jumlahRusak = 0;
                                if (delivery.KondisiBarang === 'RUSAK_SEBAGIAN') {
                                    kondisi = 'CUKUP';
                                    jumlahRusak = 1;
                                } else if (delivery.KondisiBarang === 'RUSAK_TOTAL') {
                                    kondisi = 'BURUK';
                                    jumlahRusak = order.JumlahPesanan;
                                }

                                // Resolve Processor's KodeOrder from ReferensiEksternal (which is Processor's KodePengiriman)
                                let kodeOrderProcessor = null;
                                let kodeProcessor = null;
                                if (delivery.ReferensiEksternal) {
                                    try {
                                        const procConn = getProcessorConnection();
                                        const [procRow] = await procConn.query(
                                            `SELECT o.KodeOrder, prc.KodeProcessor
                                             FROM pengiriman pg
                                             JOIN produksi pr ON pg.IdProduksi = pr.IdProduksi
                                             JOIN orders o ON pr.IdOrder = o.IdOrder
                                             LEFT JOIN processor prc ON o.IdProcessor = prc.IdProcessor
                                             WHERE pg.KodePengiriman = :ref LIMIT 1`,
                                            { type: Sequelize.QueryTypes.SELECT, replacements: { ref: delivery.ReferensiEksternal } }
                                        );
                                        if (procRow) {
                                            kodeOrderProcessor = procRow.KodeOrder;
                                            kodeProcessor = procRow.KodeProcessor || null;
                                        }
                                    } catch (e) { /* non-fatal */ }
                                }

                                await NotaPenerimaan.create({
                                    KodeNotaPenerimaan: kodeNota,
                                    IdOrder: order.IdOrder,
                                    IdRetailer: order.IdRetailer || req.user.idRetailer,
                                    KodeNotaPengirimanProcessor: delivery.KodePengiriman,
                                    TanggalPenerimaan: delivery.TanggalSampai || new Date().toISOString().split('T')[0],
                                    NamaPengirim: delivery.AsalPengirim,
                                    NamaPenerima: delivery.NamaPenerima,
                                    JumlahDikirim: order.JumlahPesanan,
                                    JumlahDiterima: Math.max(0, order.JumlahPesanan - jumlahRusak),
                                    JumlahRusak: jumlahRusak,
                                    KondisiBarang: kondisi,
                                    CatatanPenerimaan: 'Otomatis tersinkronisasi dari Kurir (' + (delivery.Keterangan || 'Terkirim') + ')'
                                }, { transaction: t });

                                let identity = await BlockchainIdentity.findOne({ where: { IdOrder: order.IdOrder }, transaction: t });
                                if (!identity) {
                                    const kodeIdentity = await generateKodeIdentity(sequelize, t);
                                    const kurirLastBlockHash = delivery.KurirLastBlockHash;
                                    const genesisPrevHash = kurirLastBlockHash || delivery.ProcessorLastBlockHash || blockchain.GENESIS_PREV_HASH;
                                    const genesisHash = blockchain.generateHash(0, genesisPrevHash, 'RECEIVE_FROM_COURIER', {
                                        kode_order: order.KodeOrder,
                                        nama_processor: order.NamaProcessor
                                    }, new Date().toISOString().replace('T', ' ').substring(0, 19), 0);

                                    identity = await BlockchainIdentity.create({
                                        KodeIdentity: kodeIdentity,
                                        IdOrder: order.IdOrder,
                                        IdRetailer: order.IdRetailer || req.user.idRetailer,
                                        KodeProcessor: kodeProcessor,
                                        KodeOrderProcessor: kodeOrderProcessor || delivery.ReferensiEksternal || null,
                                        ProcessorLastBlockHash: delivery.ProcessorLastBlockHash || null,
                                        KodePengirimanKurir: delivery.KodePengiriman || null,
                                        KurirLastBlockHash: kurirLastBlockHash || null,
                                        GenesisHash: genesisHash,
                                        LatestBlockHash: genesisHash,
                                        TotalBlocks: 0,
                                        StatusChain: 'ACTIVE',
                                    }, { transaction: t });

                                    const rxBlock = await generateKodeBlock(sequelize, t);
                                    await blockchain.createReceiveFromCourierBlock(sequelize, {
                                        idIdentity: identity.IdIdentity,
                                        idOrder: order.IdOrder,
                                        kodeBlock: rxBlock,
                                        kodeOrder: order.KodeOrder,
                                        namaProcessor: order.NamaProcessor,
                                        namaProduk: order.NamaProduk,
                                        jumlahDiterima: Math.max(0, order.JumlahPesanan - jumlahRusak),
                                        penerimaOrder: delivery.NamaPenerima || 'Sistem Penerimaan Otomatis',
                                        tanggalDiterima: delivery.TanggalSampai || new Date().toISOString().split('T')[0],
                                        kondisiTerima: kondisi,
                                        kodePengirimanKurir: delivery.KodePengiriman || null,
                                        kurirLastBlockHash: kurirLastBlockHash || null,
                                        transaction: t
                                    });
                                }

                                const kodeBlock = await generateKodeBlock(sequelize, t);
                                await blockchain.createNotaPenerimaanBlock(sequelize, {
                                    idIdentity: identity.IdIdentity,
                                    idOrder: order.IdOrder,
                                    kodeBlock,
                                    kodeNotaPenerimaan: kodeNota,
                                    kodeNotaPengirimanKurir: delivery.KodePengiriman,
                                    namaPengirim: delivery.AsalPengirim,
                                    namaPenerima: delivery.NamaPenerima,
                                    jumlahDikirim: order.JumlahPesanan,
                                    jumlahDiterima: Math.max(0, order.JumlahPesanan - jumlahRusak),
                                    jumlahRusak: jumlahRusak,
                                    kondisiBarang: kondisi,
                                    tanggalPenerimaan: delivery.TanggalSampai || new Date().toISOString().split('T')[0],
                                    transaction: t
                                });

                                await order.update({
                                    StatusOrder: delivery.KondisiBarang === 'RUSAK_TOTAL' ? 'DITOLAK' : 'DITERIMA',
                                    PenerimaOrder: delivery.NamaPenerima || order.PenerimaOrder,
                                    TanggalDiterima: delivery.TanggalSampai || new Date().toISOString().split('T')[0],
                                    JumlahDiterima: Math.max(0, order.JumlahPesanan - jumlahRusak),
                                    KondisiTerima: kondisi
                                }, { transaction: t });
                                await t.commit();
                            } catch (err) {
                                await t.rollback();
                                console.error('Auto-create nota failed:', err);
                            }
                        }
                    }
                }
            }
        } catch (e) {
            console.warn('Auto-sync kurir delivery failed', e.message);
        }

        const where = req.user.idRetailer ? { IdRetailer: req.user.idRetailer } : {};
        const notes = await NotaPenerimaan.findAll({
            where,
            include: [{ model: Order, as: 'order', attributes: ['KodeOrder', 'NamaProcessor', 'NamaProduk'] }],
            order: [['CreatedAt', 'DESC']],
        });
        res.json({ data: notes });
    } catch (error) {
        console.error('Get nota penerimaan error:', error);
        res.status(500).json({ message: 'Gagal mengambil data nota penerimaan.' });
    }
});

// POST /api/nota-penerimaan
router.post('/', authMiddleware, async (req, res) => {
    const t = await sequelize.transaction();
    try {
        const {
            idOrder, kodeNotaPengirimanKurir, kodeNotaPengirimanProcessor,
            namaPengirim, namaPenerima,
            jumlahDikirim, jumlahDiterima, jumlahRusak,
            kondisiBarang, suhuSaatTerima, catatanPenerimaan
        } = req.body;

        const kodeNotaRef = kodeNotaPengirimanKurir || kodeNotaPengirimanProcessor || null;
        const parsedDiterima = Number(jumlahDiterima);

        if (!idOrder || !namaPenerima || jumlahDiterima === undefined || jumlahDiterima === null || jumlahDiterima === '' || !Number.isFinite(parsedDiterima) || parsedDiterima < 0) {
            await t.rollback();
            return res.status(400).json({ message: 'Data nota tidak lengkap atau jumlah diterima tidak valid.' });
        }

        const order = await Order.findByPk(idOrder, { transaction: t, lock: t.LOCK.UPDATE });
        if (!order) {
            await t.rollback();
            return res.status(404).json({ message: 'Order tidak ditemukan.' });
        }
        if (req.user.role !== 'ADMIN' && order.IdRetailer && req.user.idRetailer && order.IdRetailer !== req.user.idRetailer) {
            await t.rollback();
            return res.status(403).json({ message: 'Tidak berhak membuat nota untuk order milik retailer lain.' });
        }

        const parsedDikirim = jumlahDikirim !== undefined && jumlahDikirim !== null && jumlahDikirim !== ''
            ? Number(jumlahDikirim)
            : Number(order.JumlahPesanan);
        const parsedRusak = jumlahRusak !== undefined && jumlahRusak !== null && jumlahRusak !== ''
            ? Number(jumlahRusak)
            : Math.max(0, parsedDikirim - parsedDiterima);
        const tglPenerimaan = new Date().toISOString().split('T')[0];

        const kodeNota = await generateKodeNotaPenerimaan(sequelize, t);

        const nota = await NotaPenerimaan.create({
            KodeNotaPenerimaan: kodeNota,
            IdOrder: idOrder,
            IdRetailer: req.user.idRetailer || order.IdRetailer,
            KodeNotaPengirimanProcessor: kodeNotaRef,
            TanggalPenerimaan: tglPenerimaan,
            NamaPengirim: namaPengirim || order.NamaProcessor,
            NamaPenerima: namaPenerima,
            JumlahDikirim: parsedDikirim,
            JumlahDiterima: parsedDiterima,
            JumlahRusak: parsedRusak,
            KondisiBarang: kondisiBarang || 'BAIK',
            SuhuSaatTerima: suhuSaatTerima !== undefined && suhuSaatTerima !== '' ? suhuSaatTerima : null,
            CatatanPenerimaan: catatanPenerimaan || null,
        }, { transaction: t });

        if (!['DITERIMA', 'SELESAI'].includes(order.StatusOrder)) {
            await order.update({
                StatusOrder: (kondisiBarang === 'BURUK' && parsedDiterima === 0) ? 'DITOLAK' : 'DITERIMA',
                PenerimaOrder: namaPenerima || order.PenerimaOrder,
                TanggalDiterima: tglPenerimaan,
                JumlahDiterima: parsedDiterima,
                KondisiTerima: kondisiBarang || 'BAIK'
            }, { transaction: t });
        }

        // Create blockchain block (auto-initialize identity if missing)
        let identity = await BlockchainIdentity.findOne({ where: { IdOrder: idOrder }, transaction: t });
        if (!identity) {
            const { generateKodeIdentity } = require('../utils/codeGenerator');
            const kodeIdentity = await generateKodeIdentity(sequelize, t);
            const genesisHash = blockchain.generateHash(0, blockchain.GENESIS_PREV_HASH, 'RECEIVE_FROM_COURIER', {
                kode_order: order.KodeOrder,
                nama_processor: order.NamaProcessor,
                tanggal_diterima: tglPenerimaan
            }, new Date().toISOString().replace('T', ' ').substring(0, 19), 0);

            identity = await BlockchainIdentity.create({
                KodeIdentity: kodeIdentity,
                IdOrder: order.IdOrder,
                IdRetailer: req.user.idRetailer || order.IdRetailer,
                KodePengirimanKurir: kodeNotaRef,
                GenesisHash: genesisHash,
                LatestBlockHash: genesisHash,
                TotalBlocks: 0,
                StatusChain: 'ACTIVE',
            }, { transaction: t });

            const rxBlock = await generateKodeBlock(sequelize, t);
            await blockchain.createReceiveFromCourierBlock(sequelize, {
                idIdentity: identity.IdIdentity,
                idOrder: order.IdOrder,
                kodeBlock: rxBlock,
                kodeOrder: order.KodeOrder,
                namaProcessor: order.NamaProcessor,
                namaProduk: order.NamaProduk,
                jumlahDiterima: parsedDiterima,
                penerimaOrder: namaPenerima,
                tanggalDiterima: tglPenerimaan,
                kondisiTerima: kondisiBarang || 'BAIK',
                kodePengirimanKurir: kodeNotaRef,
                kurirLastBlockHash: null,
                transaction: t
            });
        }

        if (identity) {
            const kodeBlock = await generateKodeBlock(sequelize, t);
            await blockchain.createNotaPenerimaanBlock(sequelize, {
                idIdentity: identity.IdIdentity,
                idOrder: idOrder,
                kodeBlock,
                kodeNotaPenerimaan: kodeNota,
                kodeNotaPengirimanKurir: kodeNotaRef,
                namaPengirim: namaPengirim || order.NamaProcessor,
                namaPenerima: namaPenerima,
                jumlahDikirim: parsedDikirim,
                jumlahDiterima: parsedDiterima,
                jumlahRusak: parsedRusak,
                kondisiBarang: kondisiBarang || 'BAIK',
                suhuSaatTerima: suhuSaatTerima !== undefined && suhuSaatTerima !== '' ? suhuSaatTerima : null,
                tanggalPenerimaan: tglPenerimaan,
                transaction: t
            });
        }

        await t.commit();
        res.status(201).json({ message: 'Nota penerimaan berhasil dibuat.', data: nota });
    } catch (error) {
        await t.rollback();
        console.error('Create nota penerimaan error:', error);
        res.status(500).json({ message: 'Gagal membuat nota penerimaan.' });
    }
});

module.exports = router;
