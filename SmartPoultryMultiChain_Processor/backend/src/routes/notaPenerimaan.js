const express = require('express');
const router = express.Router();
const { NotaPenerimaan, Order, BlockchainIdentity, sequelize } = require('../models');
const { generateKodeNotaPenerimaan, generateKodeBlock, generateKodeOrder, generateKodeIdentity } = require('../utils/codeGenerator');
const { createNotaPenerimaanBlock, createReceiveFromFarmBlock, generateHash } = require('../utils/blockchain');
const { authMiddleware, adminOnly } = require('../middlewares/auth');
const { getKurirConnection } = require('../config/crossChainDatabase');
const { Sequelize } = require('sequelize');

// GET /api/nota-penerimaan
router.get('/', authMiddleware, async (req, res) => {
    try {
        // --- AUTO SYNC LOGIC FROM KURIR ---
        try {
            const kurirConn = getKurirConnection();
            if (kurirConn) {
                const deliveredShipments = await kurirConn.query(
                    `SELECT p.KodePengiriman, p.UpstreamCycleId, n.TanggalSampai, p.AsalPengirim, n.NamaPenerima, b.JumlahBarang, n.KondisiBarang, n.Keterangan, bi.UpstreamChainHash, bi.LatestBlockHash AS KurirLatestBlockHash
                     FROM pengiriman p
                     JOIN notapengirimankurir n ON p.KodePengiriman = n.KodePengiriman
                     LEFT JOIN buktitandaterima b ON p.KodePengiriman = b.KodePengiriman
                     LEFT JOIN blockchainidentity bi ON p.KodePengiriman = bi.KodePengiriman
                     WHERE p.TipePengiriman = 'FARM_TO_PROCESSOR' AND (p.StatusPengiriman = 'TERKIRIM' OR p.StatusPengiriman = 'SELESAI')`,
                     { type: Sequelize.QueryTypes.SELECT }
                );

                for (const ship of deliveredShipments) {
                    if (!ship.UpstreamCycleId) continue;
                    
                    let identity = await BlockchainIdentity.findOne({
                        where: { KodeCycleFarm: ship.UpstreamCycleId }
                    });

                    let orderId = identity ? identity.IdOrder : null;
                    let currIdentityId = identity ? identity.IdIdentity : null;

                    if (!identity) {
                        const t = await sequelize.transaction();
                        try {
                            const tglSampai = ship.TanggalSampai || new Date().toISOString().split('T')[0];
                            const namaPeternakan = ship.AsalPengirim || 'Peternakan';
                            const jlh = ship.JumlahBarang || 0;
                            const mapKondisi = ship.KondisiBarang === 'RUSAK_TOTAL' ? 'Buruk' : (ship.KondisiBarang === 'RUSAK_SEBAGIAN' ? 'Cukup' : 'Baik');

                            // Try to match an existing order for this farm before creating a new one
                            const { Op } = require('sequelize');
                            let order = await Order.findOne({
                                where: {
                                    NamaPeternakan: namaPeternakan,
                                    StatusOrder: { [Op.in]: ['PENDING', 'CONFIRMED', 'DIKIRIM', 'DITERIMA'] }
                                },
                                order: [['CreatedAt', 'ASC']],
                                transaction: t
                            });

                            if (order) {
                                await order.update({
                                    StatusOrder: 'DITERIMA',
                                    PenerimaOrder: 'Sistem Penerimaan Otomatis',
                                    TanggalDiterima: tglSampai,
                                    JumlahDiterima: jlh || order.JumlahPesanan,
                                    KondisiTerima: mapKondisi
                                }, { transaction: t });
                            } else {
                                const kodeOrder = await generateKodeOrder(sequelize, t);
                                order = await Order.create({
                                    KodeOrder: kodeOrder,
                                    IdProcessor: req.user?.idProcessor || 1,
                                    NamaPeternakan: namaPeternakan,
                                    JenisAyam: 'Ayam Broiler',
                                    JumlahPesanan: jlh,
                                    TotalHarga: 0,
                                    TanggalOrder: tglSampai,
                                    TanggalDibutuhkan: tglSampai,
                                    StatusOrder: 'DITERIMA',
                                    PenerimaOrder: 'Sistem Penerimaan Otomatis',
                                    TanggalDiterima: tglSampai,
                                    JumlahDiterima: jlh,
                                    KondisiTerima: mapKondisi,
                                    DibuatOleh: req.user?.id || null
                                }, { transaction: t });
                            }

                            const kodeIdentity = await generateKodeIdentity(sequelize, t);
                            const kurirLastHash = ship.KurirLatestBlockHash || ship.UpstreamChainHash || '0000000000000000000000000000000000000000000000000000000000000000';
                            
                            const newGenesis = generateHash(0, kurirLastHash, 'RECEIVE_FROM_FARM', JSON.stringify({ kode_order: order.KodeOrder, nama_peternakan: namaPeternakan, tanggal_diterima: tglSampai }), new Date().toISOString().replace('T', ' ').substring(0, 19), 0);

                            identity = await BlockchainIdentity.create({
                                KodeIdentity: kodeIdentity,
                                IdOrder: order.IdOrder,
                                IdProcessor: order.IdProcessor || req.user?.idProcessor || 1,
                                KodePeternakan: order.KodePeternakan || null,
                                KodeCycleFarm: ship.UpstreamCycleId,
                                FarmLastBlockHash: kurirLastHash,
                                GenesisHash: newGenesis,
                                LatestBlockHash: newGenesis,
                                TotalBlocks: 0,
                                StatusChain: 'ACTIVE'
                            }, { transaction: t });

                            const rxBlock = await generateKodeBlock(sequelize, t);
                            await createReceiveFromFarmBlock(sequelize, {
                                idIdentity: identity.IdIdentity,
                                idOrder: order.IdOrder,
                                kodeBlock: rxBlock,
                                kodeOrder: order.KodeOrder,
                                namaPeternakan: namaPeternakan,
                                jenisAyam: order.JenisAyam || 'Ayam Broiler',
                                jumlahDiterima: jlh || order.JumlahPesanan,
                                penerimaOrder: 'Sistem Penerimaan Otomatis',
                                tanggalDiterima: tglSampai,
                                kondisiTerima: mapKondisi,
                                kodeCycleFarm: ship.UpstreamCycleId,
                                farmLastBlockHash: kurirLastHash,
                                transaction: t
                            });

                            await t.commit();
                            orderId = order.IdOrder;
                            currIdentityId = identity.IdIdentity;
                        } catch (e) {
                            await t.rollback();
                            console.error('Auto create order error:', e);
                            continue;
                        }
                    }

                    if (orderId && currIdentityId) {
                        const existingNota = await NotaPenerimaan.findOne({
                            where: { IdOrder: orderId, KodeNotaPengirimanFarm: ship.KodePengiriman }
                        });
                        
                        if (!existingNota) {
                            const t = await sequelize.transaction();
                            try {
                                const kodeNotaPenerimaan = await generateKodeNotaPenerimaan(sequelize, t);
                                
                                let mappedKondisi = 'BAIK';
                                if (ship.KondisiBarang === 'RUSAK_SEBAGIAN') mappedKondisi = 'CUKUP';
                                if (ship.KondisiBarang === 'RUSAK_TOTAL') mappedKondisi = 'BURUK';

                                await NotaPenerimaan.create({
                                    KodeNotaPenerimaan: kodeNotaPenerimaan,
                                    IdOrder: orderId,
                                    KodeNotaPengirimanFarm: ship.KodePengiriman,
                                    KodeCycleFarm: ship.UpstreamCycleId,
                                    TanggalPenerimaan: ship.TanggalSampai || new Date().toISOString().split('T')[0],
                                    NamaPengirim: ship.AsalPengirim || 'Kurir',
                                    NamaPenerima: ship.NamaPenerima || 'Processor',
                                    JumlahDikirim: ship.JumlahBarang || 0,
                                    JumlahDiterima: ship.JumlahBarang || 0,
                                    JumlahRusak: mappedKondisi !== 'BAIK' ? 1 : 0,
                                    KondisiAyam: mappedKondisi,
                                    SuhuSaatTerima: null,
                                    CatatanPenerimaan: ship.Keterangan || 'Diterima otomatis dari Courier System',
                                }, { transaction: t });

                                const kodeBlock = await generateKodeBlock(sequelize, t);
                                await createNotaPenerimaanBlock(sequelize, {
                                    idIdentity: currIdentityId,
                                    idOrder: orderId,
                                    kodeBlock,
                                    kodeNotaPenerimaan,
                                    kodeNotaPengirimanFarm: ship.KodePengiriman,
                                    namaPengirim: ship.AsalPengirim || 'Kurir',
                                    namaPenerima: ship.NamaPenerima || 'Processor',
                                    jumlahDikirim: ship.JumlahBarang || 0,
                                    jumlahDiterima: ship.JumlahBarang || 0,
                                    jumlahRusak: mappedKondisi !== 'BAIK' ? 1 : 0,
                                    kondisiAyam: mappedKondisi,
                                    suhuSaatTerima: null,
                                    tanggalPenerimaan: ship.TanggalSampai || new Date().toISOString().split('T')[0],
                                    transaction: t,
                                });

                                await Order.update(
                                    { StatusOrder: 'DITERIMA' },
                                    { where: { IdOrder: orderId }, transaction: t }
                                );

                                await t.commit();
                            } catch (err) {
                                await t.rollback();
                                console.error('Auto sync error:', err);
                            }
                        }
                    }
                }
            }
        } catch (e) {
            console.error('Silently ignore cross-chain error in auto sync:', e.message);
        }
        // --- END AUTO SYNC LOGIC ---

        const list = await NotaPenerimaan.findAll({
            include: [{ model: Order, as: 'order', attributes: ['KodeOrder', 'NamaPeternakan', 'JenisAyam'] }],
            order: [['CreatedAt', 'DESC']],
        });
        res.json({ data: list });
    } catch (error) {
        console.error('Get nota penerimaan error:', error);
        res.status(500).json({ message: 'Gagal mengambil data nota penerimaan.' });
    }
});

// POST /api/nota-penerimaan — create reception note (creates NOTA_PENERIMAAN block)
router.post('/', authMiddleware, async (req, res) => {
    const t = await sequelize.transaction();
    try {
        const {
            idOrder, kodeNotaPengirimanFarm, kodeCycleFarm,
            tanggalPenerimaan, namaPengirim, namaPenerima,
            jumlahDikirim, jumlahDiterima, jumlahRusak,
            kondisiAyam, suhuSaatTerima, catatanPenerimaan,
        } = req.body;

        if (!idOrder || !tanggalPenerimaan || !namaPenerima || jumlahDiterima === undefined || jumlahDiterima === null || jumlahDiterima === '') {
            await t.rollback();
            return res.status(400).json({ message: 'Data nota penerimaan tidak lengkap.' });
        }

        const parsedDiterima = Number(jumlahDiterima);
        const parsedRusak = Number(jumlahRusak || 0);
        if (!Number.isFinite(parsedDiterima) || parsedDiterima < 0 || !Number.isFinite(parsedRusak) || parsedRusak < 0) {
            await t.rollback();
            return res.status(400).json({ message: 'Jumlah diterima dan jumlah rusak tidak boleh negatif.' });
        }

        const order = await Order.findByPk(idOrder, { transaction: t });
        if (!order) {
            await t.rollback();
            return res.status(404).json({ message: 'Order tidak ditemukan.' });
        }

        const kodeNotaPenerimaan = await generateKodeNotaPenerimaan(sequelize, t);

        const nota = await NotaPenerimaan.create({
            KodeNotaPenerimaan: kodeNotaPenerimaan,
            IdOrder: idOrder,
            KodeNotaPengirimanFarm: kodeNotaPengirimanFarm || null,
            KodeCycleFarm: kodeCycleFarm || null,
            TanggalPenerimaan: tanggalPenerimaan,
            NamaPengirim: namaPengirim || order.NamaPeternakan || null,
            NamaPenerima: namaPenerima,
            JumlahDikirim: jumlahDikirim || order.JumlahPesanan || null,
            JumlahDiterima: parsedDiterima,
            JumlahRusak: parsedRusak,
            KondisiAyam: kondisiAyam || 'BAIK',
            SuhuSaatTerima: suhuSaatTerima || null,
            CatatanPenerimaan: catatanPenerimaan || null,
        }, { transaction: t });

        if (order.StatusOrder !== 'DITERIMA' && order.StatusOrder !== 'SELESAI') {
            await order.update({
                StatusOrder: 'DITERIMA',
                PenerimaOrder: namaPenerima,
                TanggalDiterima: tanggalPenerimaan,
                JumlahDiterima: parsedDiterima,
                KondisiTerima: kondisiAyam || 'BAIK'
            }, { transaction: t });
        }

        // Create NOTA_PENERIMAAN blockchain block (initialize BlockchainIdentity + RECEIVE_FROM_FARM if not yet created)
        let identity = await BlockchainIdentity.findOne({
            where: { IdOrder: idOrder },
            transaction: t,
        });

        if (!identity) {
            const kodeIdentity = await generateKodeIdentity(sequelize, t);
            const genesisPrevHash = '0000000000000000000000000000000000000000000000000000000000000000';
            const dummyGenesis = generateHash(0, genesisPrevHash, 'RECEIVE_FROM_FARM', JSON.stringify({ kode_order: order.KodeOrder }), new Date().toISOString().replace('T', ' ').substring(0, 19), 0);

            identity = await BlockchainIdentity.create({
                KodeIdentity: kodeIdentity,
                IdOrder: order.IdOrder,
                IdProcessor: order.IdProcessor || req.user?.idProcessor || 1,
                KodePeternakan: order.KodePeternakan || null,
                KodeCycleFarm: kodeCycleFarm ? parseInt(kodeCycleFarm, 10) || null : null,
                FarmLastBlockHash: null,
                GenesisHash: dummyGenesis,
                LatestBlockHash: dummyGenesis,
                TotalBlocks: 0,
                StatusChain: 'ACTIVE',
            }, { transaction: t });

            const rxBlock = await generateKodeBlock(sequelize, t);
            await createReceiveFromFarmBlock(sequelize, {
                idIdentity: identity.IdIdentity,
                idOrder: order.IdOrder,
                kodeBlock: rxBlock,
                kodeOrder: order.KodeOrder,
                namaPeternakan: order.NamaPeternakan,
                jenisAyam: order.JenisAyam,
                jumlahDiterima: parsedDiterima,
                penerimaOrder: namaPenerima,
                tanggalDiterima: tanggalPenerimaan,
                kondisiTerima: kondisiAyam || 'BAIK',
                kodeCycleFarm: kodeCycleFarm ? parseInt(kodeCycleFarm, 10) || null : null,
                farmLastBlockHash: null,
                transaction: t,
            });
        }

        if (identity) {
            const kodeBlock = await generateKodeBlock(sequelize, t);
            await createNotaPenerimaanBlock(sequelize, {
                idIdentity: identity.IdIdentity,
                idOrder: idOrder,
                kodeBlock,
                kodeNotaPenerimaan,
                kodeNotaPengirimanFarm: kodeNotaPengirimanFarm || null,
                namaPengirim: namaPengirim || order.NamaPeternakan || null,
                namaPenerima,
                jumlahDikirim: jumlahDikirim || order.JumlahPesanan || null,
                jumlahDiterima: parsedDiterima,
                jumlahRusak: parsedRusak,
                kondisiAyam: kondisiAyam || 'BAIK',
                suhuSaatTerima: suhuSaatTerima || null,
                tanggalPenerimaan,
                transaction: t,
            });
        }

        await t.commit();
        res.status(201).json({ message: 'Nota penerimaan berhasil dibuat dan block tercatat.', data: nota });
    } catch (error) {
        await t.rollback();
        console.error('Create nota penerimaan error:', error);
        res.status(500).json({ message: 'Gagal membuat nota penerimaan.' });
    }
});

// PUT /api/nota-penerimaan/:id
router.put('/:id', authMiddleware, async (req, res) => {
    try {
        const nota = await NotaPenerimaan.findByPk(req.params.id);
        if (!nota) return res.status(404).json({ message: 'Nota penerimaan tidak ditemukan.' });

        const { kondisiAyam, jumlahRusak, catatanPenerimaan } = req.body;
        await nota.update({
            KondisiAyam: kondisiAyam || nota.KondisiAyam,
            JumlahRusak: jumlahRusak !== undefined ? jumlahRusak : nota.JumlahRusak,
            CatatanPenerimaan: catatanPenerimaan !== undefined ? catatanPenerimaan : nota.CatatanPenerimaan,
        });

        res.json({ message: 'Nota penerimaan berhasil diperbarui.', data: nota });
    } catch (error) {
        console.error('Update nota penerimaan error:', error);
        res.status(500).json({ message: 'Gagal memperbarui nota penerimaan.' });
    }
});

// DELETE /api/nota-penerimaan/:id
router.delete('/:id', authMiddleware, adminOnly, async (req, res) => {
    try {
        const nota = await NotaPenerimaan.findByPk(req.params.id);
        if (!nota) return res.status(404).json({ message: 'Nota penerimaan tidak ditemukan.' });
        await nota.destroy();
        res.json({ message: 'Nota penerimaan berhasil dihapus.' });
    } catch (error) {
        console.error('Delete nota penerimaan error:', error);
        res.status(500).json({ message: 'Gagal menghapus nota penerimaan.' });
    }
});

module.exports = router;
