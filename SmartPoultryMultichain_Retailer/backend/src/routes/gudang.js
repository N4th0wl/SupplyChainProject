const express = require('express');
const router = express.Router();
const { Gudang, BlockchainIdentity, Order, Retailer, sequelize } = require('../models');
const { generateKodeGudang, generateKodeBlock, generateKodeIdentity } = require('../utils/codeGenerator');
const blockchain = require('../utils/blockchain');
const { getKurirConnection } = require('../config/crossChainDatabase');
const { Sequelize } = require('sequelize');
const { authMiddleware } = require('../middlewares/auth');

// GET /api/gudang — list all stock
router.get('/', authMiddleware, async (req, res) => {
    try {
        const where = req.user.idRetailer ? { IdRetailer: req.user.idRetailer } : {};
        const items = await Gudang.findAll({
            where,
            order: [['CreatedAt', 'DESC']],
        });
        res.json({ data: items });
    } catch (error) {
        console.error('Get gudang error:', error);
        res.status(500).json({ message: 'Gagal mengambil data gudang.' });
    }
});

// POST /api/gudang — add stock (usually from received order)
router.post('/', authMiddleware, async (req, res) => {
    const t = await sequelize.transaction();
    try {
        const {
            idOrder, namaProduk, jenisProduk, jumlahMasuk,
            satuan, hargaJual, lokasiGudang, tanggalKadaluarsa
        } = req.body;

        if (!namaProduk || !jenisProduk || !jumlahMasuk) {
            await t.rollback();
            return res.status(400).json({ message: 'Data gudang tidak lengkap.' });
        }

        const parsedMasuk = Number(jumlahMasuk);
        const parsedHargaJual = hargaJual !== undefined && hargaJual !== null && hargaJual !== '' ? Number(hargaJual) : 0;
        if (!Number.isFinite(parsedMasuk) || parsedMasuk <= 0) {
            await t.rollback();
            return res.status(400).json({ message: 'Jumlah masuk harus lebih besar dari 0.' });
        }
        if (!Number.isFinite(parsedHargaJual) || parsedHargaJual < 0) {
            await t.rollback();
            return res.status(400).json({ message: 'Harga jual tidak boleh negatif.' });
        }

        const kodeGudang = await generateKodeGudang(sequelize, t);

        const gudang = await Gudang.create({
            KodeGudang: kodeGudang,
            IdRetailer: req.user.idRetailer,
            NamaProduk: namaProduk,
            JenisProduk: jenisProduk,
            StokMasuk: parsedMasuk,
            StokKeluar: 0,
            StokSaatIni: parsedMasuk,
            Satuan: satuan || 'KG',
            HargaJual: parsedHargaJual,
            LokasiGudang: lokasiGudang || null,
            TanggalMasuk: new Date().toISOString().split('T')[0],
            TanggalKadaluarsa: tanggalKadaluarsa || null,
            StatusStok: parsedMasuk > 10 ? 'TERSEDIA' : parsedMasuk > 0 ? 'HAMPIR_HABIS' : 'HABIS',
        }, { transaction: t });

        if (idOrder) {
            await Order.update(
                { StatusOrder: 'SELESAI' },
                { where: { IdOrder: idOrder }, transaction: t }
            );
        }

        // Create blockchain block linked to order's identity or latest retailer identity
        let identity = null;
        if (idOrder) {
            identity = await BlockchainIdentity.findOne({ where: { IdOrder: idOrder }, transaction: t });
            if (!identity) {
                const order = await Order.findByPk(idOrder, { transaction: t });
                if (order) {
                    let kodePengirimanKurir = null;
                    let kurirLastBlockHash = null;
                    let processorLastBlockHash = null;
                    try {
                        const retailer = order.IdRetailer ? await Retailer.findByPk(order.IdRetailer, { transaction: t }) : null;
                        const kurirConn = getKurirConnection();
                        if (kurirConn) {
                            const [kurirShip] = await kurirConn.query(
                                `SELECT p.KodePengiriman, p.ReferensiEksternal, bi.LatestBlockHash, bi.UpstreamChainHash
                                 FROM pengiriman p
                                 LEFT JOIN blockchainidentity bi ON p.KodePengiriman = bi.KodePengiriman
                                 WHERE p.TipePengiriman = 'PROCESSOR_TO_RETAILER'
                                   AND (:namaRetailer IS NOT NULL AND p.TujuanPenerima LIKE :retailerLike)
                                 ORDER BY p.KodePengiriman DESC LIMIT 1`,
                                {
                                    type: Sequelize.QueryTypes.SELECT,
                                    replacements: {
                                        namaRetailer: retailer?.NamaRetailer || null,
                                        retailerLike: `%${retailer?.NamaRetailer || ''}%`
                                    }
                                }
                            );
                            if (kurirShip) {
                                kodePengirimanKurir = kurirShip.KodePengiriman || null;
                                kurirLastBlockHash = kurirShip.LatestBlockHash || kurirShip.UpstreamChainHash || null;
                                processorLastBlockHash = kurirShip.UpstreamChainHash || null;
                            }
                        }
                    } catch (e) { /* non-fatal */ }

                    const kodeIdentity = await generateKodeIdentity(sequelize, t);
                    const tglDiterima = order.TanggalDiterima || new Date().toISOString().split('T')[0];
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
                        KodeProcessor: null,
                        KodeOrderProcessor: null,
                        ProcessorLastBlockHash: processorLastBlockHash,
                        KodePengirimanKurir: kodePengirimanKurir,
                        KurirLastBlockHash: kurirLastBlockHash,
                        GenesisHash: genesisHash,
                        LatestBlockHash: genesisHash,
                        TotalBlocks: 0,
                        StatusChain: 'ACTIVE',
                    }, { transaction: t });

                    const genesisKodeBlock = await generateKodeBlock(sequelize, t);
                    await blockchain.createReceiveFromCourierBlock(sequelize, {
                        idIdentity: identity.IdIdentity,
                        idOrder: order.IdOrder,
                        kodeBlock: genesisKodeBlock,
                        kodeOrder: order.KodeOrder,
                        namaProcessor: order.NamaProcessor,
                        namaProduk: order.NamaProduk,
                        jumlahDiterima: order.JumlahDiterima || order.JumlahPesanan || parsedMasuk,
                        penerimaOrder: order.PenerimaOrder || req.user.nama,
                        tanggalDiterima: tglDiterima,
                        kondisiTerima: order.KondisiTerima || 'Baik',
                        kodePengirimanKurir,
                        kurirLastBlockHash,
                        transaction: t
                    });
                }
            }
        }
        if (!identity && req.user.idRetailer) {
            identity = await BlockchainIdentity.findOne({
                where: { IdRetailer: req.user.idRetailer },
                order: [['CreatedAt', 'DESC']],
                transaction: t
            });
        }

        if (identity) {
            const kodeBlock = await generateKodeBlock(sequelize, t);
            await blockchain.createStockInBlock(sequelize, {
                idIdentity: identity.IdIdentity,
                idOrder: idOrder || identity.IdOrder || null,
                idGudang: gudang.IdGudang,
                kodeBlock,
                kodeGudang: kodeGudang,
                namaProduk: namaProduk,
                jenisProduk: jenisProduk,
                jumlahMasuk: parsedMasuk,
                satuan: satuan || 'KG',
                tanggalMasuk: new Date().toISOString().split('T')[0],
                transaction: t
            });
        }

        await t.commit();
        res.status(201).json({ message: 'Stok berhasil ditambahkan.', data: gudang });
    } catch (error) {
        await t.rollback();
        console.error('Create gudang error:', error);
        res.status(500).json({ message: 'Gagal menambahkan stok.' });
    }
});

// PUT /api/gudang/:id — update stock info
router.put('/:id', authMiddleware, async (req, res) => {
    try {
        const gudang = await Gudang.findByPk(req.params.id);
        if (!gudang) return res.status(404).json({ message: 'Stok tidak ditemukan.' });
        if (req.user.role !== 'ADMIN' && gudang.IdRetailer && req.user.idRetailer && gudang.IdRetailer !== req.user.idRetailer) {
            return res.status(403).json({ message: 'Tidak berhak mengubah stok milik retailer lain.' });
        }

        const { hargaJual, lokasiGudang, tanggalKadaluarsa } = req.body;
        if (hargaJual !== undefined && hargaJual !== null && hargaJual !== '' && (!Number.isFinite(Number(hargaJual)) || Number(hargaJual) < 0)) {
            return res.status(400).json({ message: 'Harga jual tidak boleh negatif.' });
        }

        await gudang.update({
            HargaJual: hargaJual !== undefined && hargaJual !== '' ? Number(hargaJual) : gudang.HargaJual,
            LokasiGudang: lokasiGudang !== undefined ? lokasiGudang : gudang.LokasiGudang,
            TanggalKadaluarsa: tanggalKadaluarsa !== undefined ? (tanggalKadaluarsa || null) : gudang.TanggalKadaluarsa,
        });

        res.json({ message: 'Stok berhasil diperbarui.', data: gudang });
    } catch (error) {
        console.error('Update gudang error:', error);
        res.status(500).json({ message: 'Gagal memperbarui stok.' });
    }
});

module.exports = router;
