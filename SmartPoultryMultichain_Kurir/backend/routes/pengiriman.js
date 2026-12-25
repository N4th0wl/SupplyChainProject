const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/auth');
const { Pengiriman, BuktiTandaTerima, NotaPengirimanKurir, Kurir, sequelize } = require('../models');
const { generateKodePengiriman, generateKodeBukti, generateKodeNota } = require('../utils/codeGenerator');
const blockchain = require('../utils/blockchainHelper');
const { getPeternakanConnection, getPeternakanLatestHash, findPeternakanCycleByPengiriman } = require('../config/peternakanDatabase');
const { getProcessorConnection, getRetailerConnection } = require('../config/crossChainDatabase');
const { Sequelize } = require('sequelize');

// ============================================
// PENGIRIMAN (Shipment) ROUTES
// ============================================

// GET /api/pengiriman - Get all shipments
router.get('/', authMiddleware, async (req, res) => {
    try {
        const shipments = await Pengiriman.findAll({
            where: { KodePerusahaan: req.user.kodePerusahaan },
            include: [
                { model: Kurir },
                { model: BuktiTandaTerima },
                { model: NotaPengirimanKurir }
            ],
            order: [['TanggalPickup', 'DESC']]
        });
        res.json(shipments);
    } catch (error) {
        console.error('Get pengiriman error:', error);
        res.status(500).json({ error: 'Failed to get shipments' });
    }
});

// ============================================
// INCOMING SHIPMENTS (AUTO-IMPORT)
// ============================================

// GET /api/pengiriman/incoming - Get incoming shipments from Farm and Processor
router.get('/incoming', authMiddleware, async (req, res) => {
    try {
        const incoming = [];

        const existingPengiriman = await Pengiriman.findAll({
            attributes: ['ReferensiEksternal', 'KodePengiriman']
        });
        const existingRefs = existingPengiriman.map(p => p.ReferensiEksternal).filter(Boolean);

        // 1. Get from Peternakan (FARM_TO_PROCESSOR)
        try {
            const farmConn = getPeternakanConnection();
            const farmShipments = await farmConn.query(
                `SELECT pg.KodePengiriman, pg.TanggalPengiriman, pg.NamaPerusahaanPengiriman, pg.AlamatTujuan,
                        k.KodeCycle, p.NamaPeternakan,
                        bi.LatestBlockHash AS FarmLastBlockHash
                 FROM pengiriman pg
                 JOIN kandang k ON pg.KodeKandang = k.KodeKandang
                 JOIN peternakan p ON k.KodePeternakan = p.KodePeternakan
                 LEFT JOIN blockchainidentity bi ON bi.KodeCycle = k.KodeCycle
                 WHERE pg.StatusPengiriman = 'MENUNGGU_KURIR' COLLATE utf8mb4_unicode_ci`,
                { type: Sequelize.QueryTypes.SELECT }
            );

            for (const ship of farmShipments) {
                if (!existingRefs.includes(ship.KodePengiriman)) {
                    incoming.push({
                        id: ship.KodePengiriman,
                        tipePengiriman: 'FARM_TO_PROCESSOR',
                        asalPengirim: ship.NamaPeternakan || 'Peternakan',
                        tujuanPenerima: ship.NamaPerusahaanPengiriman || 'Processor',
                        alamatTujuan: ship.AlamatTujuan || '',
                        tanggal: ship.TanggalPengiriman,
                        referensiEksternal: ship.KodePengiriman,
                        upstreamCycleId: ship.KodeCycle,
                        kodeCycleFarm: ship.KodeCycle,
                        upstreamChainHash: ship.FarmLastBlockHash || null
                    });
                }
            }
        } catch (e) {
            console.warn('Farm DB cross connect failed for incoming:', e.message);
        }

        // 2. Get from Processor (PROCESSOR_TO_RETAILER)
        try {
            const procConn = getProcessorConnection();
            const procShipments = await procConn.query(
                `SELECT pg.KodePengiriman, pg.TujuanPengiriman, pg.NamaPenerima, pg.TanggalKirim,
                        pg.JumlahKirim, pg.BeratKirim, pg.StatusPengiriman,
                        pr.IdOrder, pr.KodeProduksi, pr.JenisAyam,
                        o.KodeOrder, proc.NamaProcessor, o.NamaPeternakan,
                        bi.KodeCycleFarm, bi.LatestBlockHash AS ProcessorLastBlockHash
                 FROM pengiriman pg
                 LEFT JOIN produksi pr ON pg.IdProduksi = pr.IdProduksi
                 LEFT JOIN orders o ON pr.IdOrder = o.IdOrder
                 LEFT JOIN processor proc ON o.IdProcessor = proc.IdProcessor
                 LEFT JOIN blockchainidentity bi ON bi.IdOrder = o.IdOrder AND bi.StatusChain IN ('ACTIVE', 'COMPLETED', 'TRANSFERRED')
                 WHERE pg.StatusPengiriman IN ('DISIAPKAN', 'DIKIRIM')`,
                { type: Sequelize.QueryTypes.SELECT }
            );

            for (const ship of procShipments) {
                if (!existingRefs.includes(ship.KodePengiriman)) {
                    incoming.push({
                        id: ship.KodePengiriman,
                        tipePengiriman: 'PROCESSOR_TO_RETAILER',
                        asalPengirim: ship.NamaProcessor || 'Processor',
                        tujuanPenerima: ship.NamaPenerima || 'Retailer',
                        alamatTujuan: ship.TujuanPengiriman || '',
                        tanggal: ship.TanggalKirim,
                        referensiEksternal: ship.KodePengiriman,
                        upstreamCycleId: ship.KodeCycleFarm ? parseInt(ship.KodeCycleFarm, 10) || ship.IdOrder : ship.IdOrder,
                        idOrderProcessor: ship.IdOrder,
                        jumlahKirim: ship.JumlahKirim,
                        beratKirim: ship.BeratKirim,
                        jenisAyam: ship.JenisAyam,
                        kodeOrder: ship.KodeOrder,
                        kodeCycleFarm: ship.KodeCycleFarm,
                        processorLastBlockHash: ship.ProcessorLastBlockHash,
                        upstreamChainHash: ship.ProcessorLastBlockHash || null,
                        keterangan: `Pengiriman ${ship.JumlahKirim || '?'} ekor ${ship.JenisAyam || 'ayam'} ke ${ship.NamaPenerima || 'Retailer'}`
                    });
                }
            }
        } catch (e) {
            console.warn('Processor DB cross connect failed for incoming:', e.message);
        }

        res.json(incoming);
    } catch (error) {
        console.error('Get incoming pengiriman error:', error);
        res.status(500).json({ error: 'Failed to get incoming shipments' });
    }
});

// POST /api/pengiriman/import - Import shipment from upstream
router.post('/import', authMiddleware, async (req, res) => {
    const transaction = await sequelize.transaction();
    let committed = false;
    try {
        const {
            id, tipePengiriman, asalPengirim, tujuanPenerima, alamatTujuan,
            tanggal, kodeKurir, upstreamCycleId, processorLastBlockHash,
            upstreamChainHash, kodeCycleFarm, keterangan
        } = req.body;

        if (!id || !kodeKurir || !tipePengiriman) {
            await transaction.rollback();
            return res.status(400).json({ error: 'Required fields missing: id, kodeKurir, tipePengiriman' });
        }

        const existingImport = await Pengiriman.findOne({
            where: { ReferensiEksternal: String(id), TipePengiriman: tipePengiriman },
            transaction
        });
        if (existingImport) {
            await transaction.rollback();
            return res.status(409).json({ error: `Pengiriman dengan ReferensiEksternal ${id} sudah pernah diimpor (${existingImport.KodePengiriman})` });
        }

        const kurir = await Kurir.findOne({
            where: { KodeKurir: kodeKurir, KodePerusahaan: req.user.kodePerusahaan, StatusKurir: 'AKTIF' }
        });
        if (!kurir) {
            await transaction.rollback();
            return res.status(400).json({ error: 'Invalid or inactive courier' });
        }

        // Resolve upstream chain hash & farm cycle ID automatically if not provided
        let resolvedUpstreamHash = upstreamChainHash || processorLastBlockHash || null;
        let resolvedCycleId = kodeCycleFarm ? (parseInt(kodeCycleFarm, 10) || upstreamCycleId) : upstreamCycleId;

        if (tipePengiriman === 'FARM_TO_PROCESSOR') {
            if (!resolvedCycleId && id) {
                try {
                    const cycleLookup = await findPeternakanCycleByPengiriman(id);
                    if (cycleLookup && cycleLookup.KodeCycle) {
                        resolvedCycleId = cycleLookup.KodeCycle;
                    }
                } catch (_) { /* ignore */ }
            }
            if (!resolvedUpstreamHash && resolvedCycleId) {
                try {
                    const latestFarm = await getPeternakanLatestHash(resolvedCycleId);
                    if (latestFarm && latestFarm.CurrentHash) {
                        resolvedUpstreamHash = latestFarm.CurrentHash;
                    }
                } catch (_) { /* ignore */ }
            }
        } else if (tipePengiriman === 'PROCESSOR_TO_RETAILER' && (!resolvedUpstreamHash || !kodeCycleFarm) && id) {
            try {
                const procConn = getProcessorConnection();
                const [procShip] = await procConn.query(
                    `SELECT bi.LatestBlockHash, bi.KodeCycleFarm, pr.IdOrder
                     FROM pengiriman pg
                     LEFT JOIN produksi pr ON pg.IdProduksi = pr.IdProduksi
                     LEFT JOIN blockchainidentity bi ON bi.IdOrder = pr.IdOrder
                     WHERE pg.KodePengiriman = :kodePengiriman
                     ORDER BY bi.IdIdentity DESC LIMIT 1`,
                    { type: Sequelize.QueryTypes.SELECT, replacements: { kodePengiriman: id } }
                );
                if (procShip) {
                    if (!resolvedUpstreamHash && procShip.LatestBlockHash) {
                        resolvedUpstreamHash = procShip.LatestBlockHash;
                    }
                    if (procShip.KodeCycleFarm) {
                        resolvedCycleId = parseInt(procShip.KodeCycleFarm, 10) || resolvedCycleId;
                    }
                }
            } catch (_) { /* ignore */ }
        }

        const newKodePengiriman = await generateKodePengiriman(sequelize, transaction);

        const shipment = await Pengiriman.create({
            KodePengiriman: newKodePengiriman,
            KodePerusahaan: req.user.kodePerusahaan,
            KodeKurir: kodeKurir,
            TipePengiriman: tipePengiriman,
            AsalPengirim: asalPengirim || (tipePengiriman === 'FARM_TO_PROCESSOR' ? 'Peternakan' : 'Processor'),
            TujuanPenerima: tujuanPenerima,
            AlamatAsal: null,
            AlamatTujuan: alamatTujuan,
            TanggalPickup: tanggal || new Date().toISOString().split('T')[0],
            StatusPengiriman: 'PICKUP',
            ReferensiEksternal: id,
            UpstreamCycleId: resolvedCycleId || null,
            KeteranganPengiriman: keterangan || null
        }, { transaction });

        // Create genesis block for this shipment with full upstream hash continuity
        await blockchain.createGenesisBlock(sequelize, {
            kodePerusahaan: req.user.kodePerusahaan,
            kodePengiriman: newKodePengiriman,
            tipePengiriman,
            asalPengirim: shipment.AsalPengirim,
            tujuanPenerima,
            tanggalPickup: shipment.TanggalPickup,
            kodeKurir,
            namaKurir: kurir.NamaKurir,
            referensiEksternal: id,
            upstreamChainHash: resolvedUpstreamHash,
            upstreamCycleId: resolvedCycleId || null,
            kodeCycleFarm: kodeCycleFarm || resolvedCycleId || null,
            transaction
        });

        await transaction.commit();

        // After successful import, cross-DB status updates (best-effort, non-blocking)
        if (tipePengiriman === 'FARM_TO_PROCESSOR' && id) {
            try {
                const farmConn = getPeternakanConnection();
                await farmConn.query(
                    `UPDATE pengiriman SET StatusPengiriman = 'PICKUP' WHERE KodePengiriman = :kodePengiriman`,
                    { type: Sequelize.QueryTypes.UPDATE, replacements: { kodePengiriman: id } }
                );
                console.log(`[Leg1 Import] Updated Farm pengiriman ${id} to PICKUP`);
            } catch (e) {
                console.warn('[Leg1 Import] Failed to update Farm pengiriman status (non-blocking):', e.message);
            }

            try {
                const procConn = getProcessorConnection();
                const [targetOrder] = await procConn.query(
                    `SELECT o.IdOrder
                     FROM orders o
                     LEFT JOIN blockchainidentity bi ON o.IdOrder = bi.IdOrder
                     WHERE o.StatusOrder IN ('PENDING', 'CONFIRMED')
                       AND (bi.KodeCycleFarm = :cycleFarm OR o.NamaPeternakan = :asalPengirim)
                     ORDER BY CASE WHEN bi.KodeCycleFarm = :cycleFarm THEN 0 ELSE 1 END, o.CreatedAt ASC
                     LIMIT 1`,
                    {
                        type: Sequelize.QueryTypes.SELECT,
                        replacements: {
                            cycleFarm: String(resolvedCycleId || ''),
                            asalPengirim: shipment.AsalPengirim || ''
                        }
                    }
                );
                if (targetOrder && targetOrder.IdOrder) {
                    await procConn.query(
                        `UPDATE orders SET StatusOrder = 'DIKIRIM', UpdatedAt = NOW() WHERE IdOrder = :idOrder`,
                        { type: Sequelize.QueryTypes.UPDATE, replacements: { idOrder: targetOrder.IdOrder } }
                    );
                    console.log(`[Leg1 Import] Updated Processor order #${targetOrder.IdOrder} to DIKIRIM`);
                }
            } catch (e) {
                console.warn('[Leg1 Import] Failed to update Processor order (non-blocking):', e.message);
            }
        }

        if (tipePengiriman === 'PROCESSOR_TO_RETAILER' && id) {
            try {
                const procConn = getProcessorConnection();
                await procConn.query(
                    `UPDATE pengiriman SET StatusPengiriman = 'DIKIRIM_KURIR' WHERE KodePengiriman = :kodePengiriman AND StatusPengiriman IN ('DISIAPKAN', 'DIKIRIM')`,
                    { type: Sequelize.QueryTypes.UPDATE, replacements: { kodePengiriman: id } }
                );
                console.log(`[Leg2 Import] Updated Processor pengiriman ${id} to DIKIRIM_KURIR`);
            } catch (e) {
                console.warn('[Leg2 Import] Failed to update Processor pengiriman status (non-blocking):', e.message);
            }

            try {
                const retConn = getRetailerConnection();
                let retOrder = null;

                if (upstreamCycleId) {
                    const [byRef] = await retConn.query(
                        `SELECT o.IdOrder, o.KodeOrder FROM orders o
                         WHERE o.StatusOrder IN ('PENDING', 'CONFIRMED', 'DIPROSES')
                         AND o.Catatan LIKE :refSearch
                         ORDER BY o.CreatedAt DESC LIMIT 1`,
                        { type: Sequelize.QueryTypes.SELECT, replacements: { refSearch: `%${upstreamCycleId}%` } }
                    );
                    retOrder = byRef;
                }

                if (!retOrder) {
                    const [byName] = await retConn.query(
                        `SELECT o.IdOrder, o.KodeOrder FROM orders o
                         LEFT JOIN retailer r ON o.IdRetailer = r.IdRetailer
                         WHERE r.NamaRetailer = :namaRetailer AND o.StatusOrder IN ('PENDING', 'CONFIRMED', 'DIPROSES')
                         ORDER BY o.CreatedAt ASC LIMIT 1`,
                        { type: Sequelize.QueryTypes.SELECT, replacements: { namaRetailer: tujuanPenerima } }
                    );
                    retOrder = byName;
                }

                if (retOrder) {
                    await retConn.query(
                        `UPDATE orders SET StatusOrder = 'DIKIRIM', UpdatedAt = NOW() WHERE IdOrder = :idOrder`,
                        { type: Sequelize.QueryTypes.UPDATE, replacements: { idOrder: retOrder.IdOrder } }
                    );
                    console.log(`[Leg2 Import] Updated Retailer order ${retOrder.KodeOrder} to DIKIRIM`);
                }
            } catch (e) {
                console.warn('[Leg2 Import] Failed to update Retailer order status (non-blocking):', e.message);
            }
        }

        res.status(201).json(shipment);
    } catch (error) {
        if (!transaction.finished) {
            await transaction.rollback();
        }
        console.error('Import pengiriman error:', error);
        res.status(500).json({ error: 'Failed to import shipment' });
    }
});

// GET /api/pengiriman/:id - Get single shipment
router.get('/:id', authMiddleware, async (req, res) => {
    try {
        const shipment = await Pengiriman.findOne({
            where: { KodePengiriman: req.params.id, KodePerusahaan: req.user.kodePerusahaan },
            include: [
                { model: Kurir },
                { model: BuktiTandaTerima },
                { model: NotaPengirimanKurir }
            ]
        });

        if (!shipment) {
            return res.status(404).json({ error: 'Shipment not found' });
        }

        res.json(shipment);
    } catch (error) {
        console.error('Get single pengiriman error:', error);
        res.status(500).json({ error: 'Failed to get shipment' });
    }
});

// POST /api/pengiriman - Create new shipment + genesis block
router.post('/', authMiddleware, async (req, res) => {
    const transaction = await sequelize.transaction();
    try {
        const { kodeKurir, tipePengiriman, asalPengirim, tujuanPenerima, alamatAsal, alamatTujuan, tanggalPickup, tanggalEstimasiTiba, keterangan, referensiEksternal, upstreamCycleId, upstreamChainHash } = req.body;

        if (!kodeKurir || !tipePengiriman || !asalPengirim || !tujuanPenerima || !tanggalPickup) {
            await transaction.rollback();
            return res.status(400).json({ error: 'Required fields: kodeKurir, tipePengiriman, asalPengirim, tujuanPenerima, tanggalPickup' });
        }

        const kurir = await Kurir.findOne({
            where: { KodeKurir: kodeKurir, KodePerusahaan: req.user.kodePerusahaan, StatusKurir: 'AKTIF' }
        });
        if (!kurir) {
            await transaction.rollback();
            return res.status(400).json({ error: 'Invalid or inactive courier' });
        }

        let resolvedUpstreamHash = upstreamChainHash || null;
        let resolvedCycleId = upstreamCycleId || null;

        if (tipePengiriman === 'FARM_TO_PROCESSOR') {
            if (!resolvedCycleId && referensiEksternal) {
                try {
                    const cycleLookup = await findPeternakanCycleByPengiriman(referensiEksternal);
                    if (cycleLookup && cycleLookup.KodeCycle) {
                        resolvedCycleId = cycleLookup.KodeCycle;
                    }
                } catch (_) { /* ignore */ }
            }
            if (!resolvedUpstreamHash && resolvedCycleId) {
                try {
                    const latestFarm = await getPeternakanLatestHash(resolvedCycleId);
                    if (latestFarm && latestFarm.CurrentHash) {
                        resolvedUpstreamHash = latestFarm.CurrentHash;
                    }
                } catch (_) { /* ignore */ }
            }
        } else if (tipePengiriman === 'PROCESSOR_TO_RETAILER' && (!resolvedUpstreamHash || !resolvedCycleId) && referensiEksternal) {
            try {
                const procConn = getProcessorConnection();
                const [procShip] = await procConn.query(
                    `SELECT bi.LatestBlockHash, bi.KodeCycleFarm
                     FROM pengiriman pg
                     LEFT JOIN produksi pr ON pg.IdProduksi = pr.IdProduksi
                     LEFT JOIN blockchainidentity bi ON bi.IdOrder = pr.IdOrder
                     WHERE pg.KodePengiriman = :kodePengiriman
                     ORDER BY bi.IdIdentity DESC LIMIT 1`,
                    { type: Sequelize.QueryTypes.SELECT, replacements: { kodePengiriman: referensiEksternal } }
                );
                if (procShip) {
                    if (!resolvedUpstreamHash && procShip.LatestBlockHash) {
                        resolvedUpstreamHash = procShip.LatestBlockHash;
                    }
                    if (!resolvedCycleId && procShip.KodeCycleFarm) {
                        resolvedCycleId = parseInt(procShip.KodeCycleFarm, 10) || null;
                    }
                }
            } catch (_) { /* ignore */ }
        }

        const kodePengiriman = await generateKodePengiriman(sequelize, transaction);

        const shipment = await Pengiriman.create({
            KodePengiriman: kodePengiriman,
            KodePerusahaan: req.user.kodePerusahaan,
            KodeKurir: kodeKurir,
            TipePengiriman: tipePengiriman,
            AsalPengirim: asalPengirim,
            TujuanPenerima: tujuanPenerima,
            AlamatAsal: alamatAsal || null,
            AlamatTujuan: alamatTujuan || null,
            TanggalPickup: tanggalPickup,
            TanggalEstimasiTiba: tanggalEstimasiTiba || null,
            StatusPengiriman: 'PICKUP',
            KeteranganPengiriman: keterangan || null,
            ReferensiEksternal: referensiEksternal || null,
            UpstreamCycleId: resolvedCycleId
        }, { transaction });

        await blockchain.createGenesisBlock(sequelize, {
            kodePerusahaan: req.user.kodePerusahaan,
            kodePengiriman,
            tipePengiriman,
            asalPengirim,
            tujuanPenerima,
            tanggalPickup,
            kodeKurir,
            namaKurir: kurir.NamaKurir,
            referensiEksternal: referensiEksternal || null,
            upstreamChainHash: resolvedUpstreamHash,
            upstreamCycleId: resolvedCycleId,
            transaction
        });

        await transaction.commit();

        const result = await Pengiriman.findByPk(kodePengiriman, {
            include: [{ model: Kurir }]
        });
        res.status(201).json(result);
    } catch (error) {
        await transaction.rollback();
        console.error('Create pengiriman error:', error);
        res.status(500).json({ error: 'Failed to create shipment' });
    }
});

// ============================================
// BUKTI TANDA TERIMA (Proof of Receipt) ROUTES
// ============================================

// POST /api/pengiriman/:id/bukti - Create proof of receipt
router.post('/:id/bukti', authMiddleware, async (req, res) => {
    const transaction = await sequelize.transaction();
    try {
        const kodePengiriman = req.params.id;
        const { tanggalTerima, namaPengirim, namaPenerima, jumlahBarang, beratTotal, keterangan } = req.body;

        if (!tanggalTerima || !namaPengirim || !namaPenerima) {
            await transaction.rollback();
            return res.status(400).json({ error: 'Required fields: tanggalTerima, namaPengirim, namaPenerima' });
        }

        const shipment = await Pengiriman.findOne({
            where: { KodePengiriman: kodePengiriman, KodePerusahaan: req.user.kodePerusahaan },
            transaction
        });
        if (!shipment) {
            await transaction.rollback();
            return res.status(404).json({ error: 'Shipment not found' });
        }
        if (shipment.StatusPengiriman === 'TERKIRIM' || shipment.StatusPengiriman === 'GAGAL') {
            await transaction.rollback();
            return res.status(400).json({ error: `Tidak dapat membuat bukti untuk pengiriman berstatus ${shipment.StatusPengiriman}` });
        }

        const existingBukti = await BuktiTandaTerima.findOne({ where: { KodePengiriman: kodePengiriman }, transaction });
        if (existingBukti) {
            await transaction.rollback();
            return res.status(400).json({ error: 'Bukti tanda terima sudah ada untuk pengiriman ini' });
        }

        const kodeBukti = await generateKodeBukti(sequelize, transaction);

        const bukti = await BuktiTandaTerima.create({
            KodeBukti: kodeBukti,
            KodePengiriman: kodePengiriman,
            TanggalTerima: tanggalTerima,
            NamaPengirim: namaPengirim,
            NamaPenerima: namaPenerima,
            JumlahBarang: jumlahBarang || null,
            BeratTotal: beratTotal || null,
            Keterangan: keterangan || null
        }, { transaction });

        shipment.StatusPengiriman = 'DALAM_PERJALANAN';
        await shipment.save({ transaction });

        await blockchain.createPickupBlock(sequelize, {
            kodePerusahaan: req.user.kodePerusahaan,
            kodePengiriman,
            tipePengiriman: shipment.TipePengiriman,
            kodeBukti,
            namaPengirim,
            namaPenerima,
            jumlahBarang: jumlahBarang || 0,
            beratTotal: beratTotal || 0,
            tanggalTerima,
            keterangan: keterangan || '',
            transaction
        });

        await transaction.commit();

        if (shipment.TipePengiriman === 'FARM_TO_PROCESSOR' && shipment.ReferensiEksternal) {
            try {
                const farmConn = getPeternakanConnection();
                await farmConn.query(
                    `UPDATE pengiriman SET StatusPengiriman = 'DALAM_PERJALANAN' WHERE KodePengiriman = :kodePengiriman`,
                    { type: Sequelize.QueryTypes.UPDATE, replacements: { kodePengiriman: shipment.ReferensiEksternal } }
                );
                console.log(`[Leg1 Bukti] Updated Farm pengiriman ${shipment.ReferensiEksternal} to DALAM_PERJALANAN`);
            } catch (e) {
                console.warn('[Leg1 Bukti] Failed to update Farm pengiriman status:', e.message);
            }
        }

        if (shipment.TipePengiriman === 'PROCESSOR_TO_RETAILER' && shipment.ReferensiEksternal) {
            try {
                const procConn = getProcessorConnection();
                await procConn.query(
                    `UPDATE pengiriman SET StatusPengiriman = 'DALAM_PERJALANAN' WHERE KodePengiriman = :kodePengiriman`,
                    { type: Sequelize.QueryTypes.UPDATE, replacements: { kodePengiriman: shipment.ReferensiEksternal } }
                );
                console.log(`[Leg2 Bukti] Updated Processor pengiriman ${shipment.ReferensiEksternal} to DALAM_PERJALANAN`);
            } catch (e) {
                console.warn('[Leg2 Bukti] Failed to update Processor pengiriman status:', e.message);
            }
        }

        res.status(201).json(bukti);
    } catch (error) {
        if (!transaction.finished) {
            await transaction.rollback();
        }
        console.error('Create bukti error:', error);
        res.status(500).json({ error: 'Failed to create proof of receipt' });
    }
});

// ============================================
// NOTA PENGIRIMAN (Delivery Note) ROUTES
// ============================================

// POST /api/pengiriman/:id/nota - Create delivery note (completes the shipment)
router.post('/:id/nota', authMiddleware, async (req, res) => {
    const transaction = await sequelize.transaction();
    try {
        const kodePengiriman = req.params.id;
        const { tanggalSampai, namaPenerima, kondisiBarang, keterangan } = req.body;

        if (!tanggalSampai || !namaPenerima) {
            await transaction.rollback();
            return res.status(400).json({ error: 'Required fields: tanggalSampai, namaPenerima' });
        }

        const validKondisi = ['BAIK', 'RUSAK_SEBAGIAN', 'RUSAK_TOTAL'];
        const finalKondisi = kondisiBarang || 'BAIK';
        if (!validKondisi.includes(finalKondisi)) {
            await transaction.rollback();
            return res.status(400).json({ error: 'Kondisi barang tidak valid' });
        }

        const shipment = await Pengiriman.findOne({
            where: { KodePengiriman: kodePengiriman, KodePerusahaan: req.user.kodePerusahaan },
            transaction
        });
        if (!shipment) {
            await transaction.rollback();
            return res.status(404).json({ error: 'Shipment not found' });
        }

        const bukti = await BuktiTandaTerima.findOne({ where: { KodePengiriman: kodePengiriman }, transaction });
        if (!bukti) {
            await transaction.rollback();
            return res.status(400).json({ error: 'Bukti tanda terima belum dibuat' });
        }

        const existingNota = await NotaPengirimanKurir.findOne({ where: { KodePengiriman: kodePengiriman }, transaction });
        if (existingNota) {
            await transaction.rollback();
            return res.status(400).json({ error: 'Nota pengiriman sudah ada untuk pengiriman ini' });
        }

        const kodeNota = await generateKodeNota(sequelize, transaction);

        const nota = await NotaPengirimanKurir.create({
            KodeNota: kodeNota,
            KodePengiriman: kodePengiriman,
            TanggalSampai: tanggalSampai,
            NamaPenerima: namaPenerima,
            KondisiBarang: finalKondisi,
            Keterangan: keterangan || null
        }, { transaction });

        shipment.StatusPengiriman = finalKondisi === 'RUSAK_TOTAL' ? 'GAGAL' : 'TERKIRIM';
        await shipment.save({ transaction });

        await blockchain.createDeliveryBlock(sequelize, {
            kodePerusahaan: req.user.kodePerusahaan,
            kodePengiriman,
            tipePengiriman: shipment.TipePengiriman,
            kodeNota,
            namaPenerima,
            kondisiBarang: finalKondisi,
            tanggalSampai,
            keterangan: keterangan || '',
            transaction
        });

        await transaction.commit();

        if (shipment.TipePengiriman === 'FARM_TO_PROCESSOR') {
            if (shipment.ReferensiEksternal) {
                try {
                    const farmConn = getPeternakanConnection();
                    await farmConn.query(
                        `UPDATE notapengiriman np
                         JOIN pengiriman pg ON np.KodePengiriman = pg.KodePengiriman
                         SET np.TanggalPenerimaan = :tanggalSampai
                         WHERE pg.KodePengiriman = :kodePengiriman`,
                        {
                            type: Sequelize.QueryTypes.UPDATE,
                            replacements: { tanggalSampai, kodePengiriman: shipment.ReferensiEksternal }
                        }
                    );

                    await farmConn.query(
                        `UPDATE pengiriman SET StatusPengiriman = :statusPengiriman WHERE KodePengiriman = :kodePengiriman`,
                        {
                            type: Sequelize.QueryTypes.UPDATE,
                            replacements: { statusPengiriman: finalKondisi === 'RUSAK_TOTAL' ? 'GAGAL' : 'TERKIRIM', kodePengiriman: shipment.ReferensiEksternal }
                        }
                    );
                    console.log(`[Leg1 Complete] Updated Farm tracking status and NotaPengiriman for ${shipment.ReferensiEksternal}`);
                } catch (e) {
                    console.warn('[Leg1] Failed to update Farm pengiriman status (non-blocking):', e.message);
                }

                try {
                    const procConn = getProcessorConnection();
                    if (finalKondisi !== 'RUSAK_TOTAL' && (shipment.UpstreamCycleId || shipment.AsalPengirim)) {
                        const [targetOrder] = await procConn.query(
                            `SELECT o.IdOrder
                             FROM orders o
                             LEFT JOIN blockchainidentity bi ON o.IdOrder = bi.IdOrder
                             WHERE o.StatusOrder IN ('PENDING', 'CONFIRMED', 'DIKIRIM')
                               AND (bi.KodeCycleFarm = :kodeCycleFarm OR o.NamaPeternakan = :asalPengirim)
                             ORDER BY CASE WHEN bi.KodeCycleFarm = :kodeCycleFarm THEN 0 ELSE 1 END, o.CreatedAt ASC
                             LIMIT 1`,
                            {
                                type: Sequelize.QueryTypes.SELECT,
                                replacements: {
                                    kodeCycleFarm: String(shipment.UpstreamCycleId || ''),
                                    asalPengirim: shipment.AsalPengirim || ''
                                }
                            }
                        );
                        if (targetOrder && targetOrder.IdOrder) {
                            await procConn.query(
                                `UPDATE orders
                                 SET StatusOrder = 'DITERIMA', TanggalDiterima = :tanggalSampai, PenerimaOrder = COALESCE(PenerimaOrder, :namaPenerima), UpdatedAt = NOW()
                                 WHERE IdOrder = :idOrder`,
                                {
                                    type: Sequelize.QueryTypes.UPDATE,
                                    replacements: { tanggalSampai, namaPenerima, idOrder: targetOrder.IdOrder }
                                }
                            );
                        }
                    }
                } catch (e) {
                    console.warn('[Leg1] Failed to update Processor order status (non-blocking):', e.message);
                }
            }
        }

        if (shipment.TipePengiriman === 'PROCESSOR_TO_RETAILER') {
            if (shipment.ReferensiEksternal) {
                try {
                    const procConn = getProcessorConnection();
                    const newStatus = shipment.StatusPengiriman === 'GAGAL' ? 'GAGAL' : 'TERKIRIM';
                    await procConn.query(
                        `UPDATE pengiriman SET StatusPengiriman = :newStatus, TanggalSampai = :tanggalSampai WHERE KodePengiriman = :kodePengiriman`,
                        {
                            type: Sequelize.QueryTypes.UPDATE,
                            replacements: { newStatus, tanggalSampai, kodePengiriman: shipment.ReferensiEksternal }
                        }
                    );

                    try {
                        const [procPeng] = await procConn.query(
                            `SELECT pg.IdProduksi, pr.IdOrder
                             FROM pengiriman pg
                             LEFT JOIN produksi pr ON pg.IdProduksi = pr.IdProduksi
                             WHERE pg.KodePengiriman = :kodePengiriman`,
                            { type: Sequelize.QueryTypes.SELECT, replacements: { kodePengiriman: shipment.ReferensiEksternal } }
                        );
                        if (procPeng && procPeng.IdOrder) {
                            await procConn.query(
                                `UPDATE orders SET StatusOrder = 'SELESAI', UpdatedAt = NOW() WHERE IdOrder = :idOrder AND StatusOrder NOT IN ('SELESAI')`,
                                { type: Sequelize.QueryTypes.UPDATE, replacements: { idOrder: procPeng.IdOrder } }
                            );
                        }
                    } catch (innerErr) {
                        console.warn('[Leg2] Failed to update Processor internal order status:', innerErr.message);
                    }
                } catch (e) {
                    console.warn('[Leg2] Failed to update Processor pengiriman status (non-blocking):', e.message);
                }
            }

            if (shipment.ReferensiEksternal) {
                try {
                    const retConn = getRetailerConnection();
                    let retOrder = null;

                    if (shipment.UpstreamCycleId) {
                        const [byRef] = await retConn.query(
                            `SELECT o.IdOrder, o.KodeOrder, o.StatusOrder
                             FROM orders o
                             WHERE o.StatusOrder IN ('PENDING', 'CONFIRMED', 'DIPROSES', 'DIKIRIM')
                             AND o.Catatan LIKE :refSearch
                             ORDER BY o.CreatedAt DESC LIMIT 1`,
                            { type: Sequelize.QueryTypes.SELECT, replacements: { refSearch: `%${shipment.UpstreamCycleId}%` } }
                        );
                        retOrder = byRef;
                    }

                    if (!retOrder) {
                        const [byName] = await retConn.query(
                            `SELECT o.IdOrder, o.KodeOrder, o.StatusOrder
                             FROM orders o
                             LEFT JOIN retailer r ON o.IdRetailer = r.IdRetailer
                             WHERE r.NamaRetailer = :namaRetailer
                               AND o.StatusOrder IN ('PENDING', 'CONFIRMED', 'DIPROSES', 'DIKIRIM')
                             ORDER BY o.CreatedAt ASC LIMIT 1`,
                            { type: Sequelize.QueryTypes.SELECT, replacements: { namaRetailer: shipment.TujuanPenerima } }
                        );
                        retOrder = byName;
                    }

                    if (retOrder) {
                        const retStatus = shipment.StatusPengiriman === 'GAGAL' ? 'DITOLAK' : 'DITERIMA';
                        await retConn.query(
                            `UPDATE orders SET StatusOrder = :retStatus, TanggalDiterima = :tanggalSampai, UpdatedAt = NOW()
                             WHERE IdOrder = :idOrder`,
                            { type: Sequelize.QueryTypes.UPDATE, replacements: { retStatus, tanggalSampai, idOrder: retOrder.IdOrder } }
                        );
                        console.log(`[Leg2 Complete] Updated Retailer order ${retOrder.KodeOrder} to ${retStatus}`);
                    }
                } catch (e) {
                    console.warn('[Leg2] Failed to update Retailer order status (non-blocking):', e.message);
                }
            }
        }

        res.status(201).json(nota);
    } catch (error) {
        if (!transaction.finished) {
            await transaction.rollback();
        }
        console.error('Create nota error:', error);
        res.status(500).json({ error: 'Failed to create delivery note' });
    }
});

module.exports = router;
