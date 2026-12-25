const express = require('express');
const router = express.Router();
const { Produksi, Order, TugasProduksi, Karyawan, QualityControl, BlockchainIdentity, sequelize } = require('../models');
const { generateKodeProduksi, generateKodeBlock, generateKodeIdentity } = require('../utils/codeGenerator');
const { createProcessingBlock, createReceiveFromFarmBlock, generateHash, GENESIS_PREV_HASH } = require('../utils/blockchain');
const { getKurirConnection, getPeternakanConnection } = require('../config/crossChainDatabase');
const { Sequelize } = require('sequelize');
const { authMiddleware, adminOnly } = require('../middlewares/auth');

// GET /api/produksi
router.get('/', authMiddleware, async (req, res) => {
    try {
        const produksiList = await Produksi.findAll({
            include: [
                { model: Order, as: 'order', attributes: ['KodeOrder', 'NamaPeternakan'] },
                { model: TugasProduksi, as: 'tugas', attributes: ['KodeTugas', 'NamaTugas'] },
                { model: Karyawan, as: 'karyawan', attributes: ['KodeKaryawan', 'NamaLengkap'] },
            ],
            order: [['CreatedAt', 'DESC']],
        });
        res.json({ data: produksiList });
    } catch (error) {
        console.error('Get produksi error:', error);
        res.status(500).json({ message: 'Gagal mengambil data produksi.' });
    }
});

// POST /api/produksi — create production record (creates PROCESSING block)
router.post('/', authMiddleware, async (req, res) => {
    const t = await sequelize.transaction();
    try {
        const {
            idOrder, idTugas, idKaryawan,
            tanggalProduksi, jenisAyam, jumlahInput, jumlahOutput,
            beratTotal, varian, sertifikatHalal, catatan,
        } = req.body;

        if (!idOrder || !tanggalProduksi || !jenisAyam || jumlahInput === undefined || jumlahInput === '' || jumlahOutput === undefined || jumlahOutput === '') {
            await t.rollback();
            return res.status(400).json({ message: 'Data produksi tidak lengkap.' });
        }

        const parsedInput = Number(jumlahInput);
        const parsedOutput = Number(jumlahOutput);
        if (!Number.isFinite(parsedInput) || parsedInput <= 0 || !Number.isFinite(parsedOutput) || parsedOutput < 0) {
            await t.rollback();
            return res.status(400).json({ message: 'Jumlah input harus > 0 dan jumlah output tidak boleh negatif.' });
        }
        if (parsedOutput > parsedInput) {
            await t.rollback();
            return res.status(400).json({ message: 'Jumlah output tidak boleh melebihi jumlah input.' });
        }

        const order = await Order.findByPk(idOrder, { transaction: t });
        if (!order) {
            await t.rollback();
            return res.status(404).json({ message: 'Order tidak ditemukan.' });
        }
        if (order.StatusOrder !== 'DITERIMA' && order.StatusOrder !== 'SELESAI') {
            await t.rollback();
            return res.status(400).json({ message: 'Produksi hanya dapat dicatat untuk order yang sudah DITERIMA.' });
        }

        const kodeProduksi = await generateKodeProduksi(sequelize, t);
        const produksi = await Produksi.create({
            KodeProduksi: kodeProduksi,
            IdOrder: idOrder,
            IdTugas: idTugas || null,
            IdKaryawan: idKaryawan || null,
            TanggalProduksi: tanggalProduksi,
            JenisAyam: jenisAyam,
            JumlahInput: parsedInput,
            JumlahOutput: parsedOutput,
            BeratTotal: beratTotal || 0,
            Varian: varian || null,
            SertifikatHalal: sertifikatHalal || 'TIDAK_ADA',
            Catatan: catatan || null,
        }, { transaction: t });

        // Create PROCESSING blockchain block (match IdOrder regardless of StatusChain so multi-batch orders record all blocks)
        let identity = await BlockchainIdentity.findOne({
            where: { IdOrder: idOrder },
            transaction: t,
        });

        // Auto-initialize BlockchainIdentity + RECEIVE_FROM_FARM genesis block if order was auto-received via Kurir delivery note
        if (!identity) {
            let kodeCycleFarm = null;
            let farmLastBlockHash = null;
            let kodePeternakan = order.KodePeternakan || null;

            try {
                const kurirConn = getKurirConnection();
                if (kurirConn) {
                    const [kurirShip] = await kurirConn.query(
                        `SELECT bi.UpstreamCycleId, bi.LatestBlockHash, bi.UpstreamChainHash
                         FROM pengiriman p
                         JOIN blockchainidentity bi ON p.KodePengiriman = bi.KodePengiriman
                         WHERE p.TipePengiriman = 'FARM_TO_PROCESSOR'
                           AND p.AsalPengirim LIKE :farmLike
                         ORDER BY p.KodePengiriman DESC LIMIT 1`,
                        {
                            type: Sequelize.QueryTypes.SELECT,
                            replacements: { farmLike: `%${order.NamaPeternakan || ''}%` }
                        }
                    );
                    if (kurirShip) {
                        kodeCycleFarm = kurirShip.UpstreamCycleId || null;
                        farmLastBlockHash = kurirShip.LatestBlockHash || kurirShip.UpstreamChainHash || null;
                    }
                }
            } catch (e) { /* non-fatal */ }

            if (!farmLastBlockHash || !kodeCycleFarm) {
                try {
                    const petConn = getPeternakanConnection();
                    if (petConn) {
                        const [farmChain] = await petConn.query(
                            `SELECT bi.KodeCycle, bi.KodePeternakan, bi.LatestBlockHash
                             FROM blockchainidentity bi
                             JOIN peternakan p ON bi.KodePeternakan = p.KodePeternakan
                             WHERE (:kodePeternakan IS NOT NULL AND p.KodePeternakan = :kodePeternakan)
                                OR p.NamaPeternakan LIKE :farmLike
                             ORDER BY bi.CreatedAt DESC LIMIT 1`,
                            {
                                type: Sequelize.QueryTypes.SELECT,
                                replacements: {
                                    kodePeternakan: kodePeternakan || null,
                                    farmLike: `%${order.NamaPeternakan || ''}%`
                                }
                            }
                        );
                        if (farmChain) {
                            if (!kodeCycleFarm) kodeCycleFarm = farmChain.KodeCycle;
                            if (!kodePeternakan) kodePeternakan = farmChain.KodePeternakan;
                            if (!farmLastBlockHash) farmLastBlockHash = farmChain.LatestBlockHash;
                        }
                    }
                } catch (e) { /* non-fatal */ }
            }

            const kodeIdentity = await generateKodeIdentity(sequelize, t);
            const tglDiterima = order.TanggalDiterima || tanggalProduksi || new Date().toISOString().split('T')[0];
            const genesisPrevHash = farmLastBlockHash || GENESIS_PREV_HASH;
            const genesisHash = generateHash(
                0,
                genesisPrevHash,
                'RECEIVE_FROM_FARM',
                JSON.stringify({
                    kode_order: order.KodeOrder,
                    nama_peternakan: order.NamaPeternakan,
                    tanggal_diterima: tglDiterima,
                }),
                new Date().toISOString().replace('T', ' ').substring(0, 19),
                0
            );

            identity = await BlockchainIdentity.create({
                KodeIdentity: kodeIdentity,
                IdOrder: order.IdOrder,
                IdProcessor: req.user.idProcessor || order.IdProcessor || null,
                KodePeternakan: kodePeternakan,
                KodeCycleFarm: kodeCycleFarm,
                FarmLastBlockHash: farmLastBlockHash,
                GenesisHash: genesisHash,
                LatestBlockHash: genesisHash,
                TotalBlocks: 0,
                StatusChain: 'ACTIVE',
            }, { transaction: t });

            const genesisKodeBlock = await generateKodeBlock(sequelize, t);
            await createReceiveFromFarmBlock(sequelize, {
                idIdentity: identity.IdIdentity,
                idOrder: order.IdOrder,
                kodeBlock: genesisKodeBlock,
                kodeOrder: order.KodeOrder,
                namaPeternakan: order.NamaPeternakan,
                jenisAyam: order.JenisAyam,
                jumlahDiterima: order.JumlahDiterima || order.JumlahPesanan || parsedInput,
                penerimaOrder: order.PenerimaOrder || req.user.nama,
                tanggalDiterima: tglDiterima,
                kondisiTerima: order.KondisiTerima || 'Baik',
                kodeCycleFarm,
                farmLastBlockHash,
                transaction: t,
            });
        }

        if (identity) {
            const kodeBlock = await generateKodeBlock(sequelize, t);
            await createProcessingBlock(sequelize, {
                idIdentity: identity.IdIdentity,
                idOrder: idOrder,
                idProduksi: produksi.IdProduksi,
                kodeBlock,
                kodeProduksi,
                jenisAyam,
                jumlahInput: parsedInput,
                jumlahOutput: parsedOutput,
                beratTotal: beratTotal || 0,
                varian: varian || '',
                tanggalProduksi,
                sertifikatHalal: sertifikatHalal || 'TIDAK_ADA',
                transaction: t,
            });
        }

        // Update tugas status if linked
        if (idTugas) {
            await TugasProduksi.update(
                { StatusTugas: 'SEDANG_DIKERJAKAN' },
                { where: { IdTugas: idTugas }, transaction: t }
            );
        }

        await t.commit();
        res.status(201).json({ message: 'Produksi berhasil dicatat.', data: produksi });
    } catch (error) {
        await t.rollback();
        console.error('Create produksi error:', error);
        res.status(500).json({ message: 'Gagal mencatat produksi.' });
    }
});

// PUT /api/produksi/:id
router.put('/:id', authMiddleware, async (req, res) => {
    try {
        const produksi = await Produksi.findByPk(req.params.id);
        if (!produksi) return res.status(404).json({ message: 'Produksi tidak ditemukan.' });

        const { jumlahOutput, beratTotal, varian, sertifikatHalal, statusProduksi, catatan } = req.body;
        if (jumlahOutput !== undefined) {
            const parsedOut = Number(jumlahOutput);
            if (!Number.isFinite(parsedOut) || parsedOut < 0 || parsedOut > Number(produksi.JumlahInput)) {
                return res.status(400).json({ message: 'Jumlah output harus antara 0 hingga jumlah input.' });
            }
        }
        await produksi.update({
            JumlahOutput: jumlahOutput !== undefined ? Number(jumlahOutput) : produksi.JumlahOutput,
            BeratTotal: beratTotal !== undefined ? beratTotal : produksi.BeratTotal,
            Varian: varian !== undefined ? varian : produksi.Varian,
            SertifikatHalal: sertifikatHalal || produksi.SertifikatHalal,
            StatusProduksi: statusProduksi || produksi.StatusProduksi,
            Catatan: catatan !== undefined ? catatan : produksi.Catatan,
        });

        res.json({ message: 'Produksi berhasil diperbarui.', data: produksi });
    } catch (error) {
        console.error('Update produksi error:', error);
        res.status(500).json({ message: 'Gagal memperbarui produksi.' });
    }
});

// DELETE /api/produksi/:id
router.delete('/:id', authMiddleware, adminOnly, async (req, res) => {
    try {
        const produksi = await Produksi.findByPk(req.params.id);
        if (!produksi) return res.status(404).json({ message: 'Produksi tidak ditemukan.' });
        await produksi.destroy();
        res.json({ message: 'Data produksi berhasil dihapus.' });
    } catch (error) {
        console.error('Delete produksi error:', error);
        res.status(500).json({ message: 'Gagal menghapus data produksi.' });
    }
});

module.exports = router;
