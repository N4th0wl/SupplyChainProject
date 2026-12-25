const express = require('express');
const router = express.Router();
const { Panen, Pengiriman, NotaPengiriman, Kandang, Staf, sequelize } = require('../models');
const { authMiddleware } = require('../middleware/auth');
const { generateKodePanen, generateKodePengiriman, generateKodeNotaPengiriman } = require('../utils/codeGenerator');
const blockchain = require('../utils/blockchainHelper');
const { getProcessorConnection } = require('../config/crossChainDatabase');
const { Sequelize } = require('sequelize');
require('dotenv').config();

// Single Processor Configuration
const PROCESSOR_NAME = process.env.PROCESSOR_NAME || 'Processor';
const PROCESSOR_ADDRESS = process.env.PROCESSOR_ADDRESS || '';

router.use(authMiddleware);

// =====================================================
// HELPER: Verify kandang belongs to user's peternakan
// =====================================================
async function verifyKandangOwnership(kodeKandang, kodePeternakan) {
    const kandang = await Kandang.findOne({
        where: { KodeKandang: kodeKandang, KodePeternakan: kodePeternakan }
    });
    return kandang;
}

// =====================================================
// PENGIRIMAN ROUTES (MUST BE BEFORE /:id)
// =====================================================

// GET /api/panen/pengiriman/all - Get all pengiriman
router.get('/pengiriman/all', async (req, res) => {
    try {
        const kodePeternakan = req.user.kodePeternakan;

        const pengirimans = await sequelize.query(`
            SELECT pg.KodePengiriman, pg.KodePanen, pg.KodeKandang, pg.KodeStaf,
                   pg.TanggalPengiriman, pg.NamaPerusahaanPengiriman, pg.AlamatTujuan, pg.StatusPengiriman,
                   p.TanggalPanen, p.TotalBerat, p.TotalHarga,
                   s.NamaStaf,
                   k.KodeKandang AS KandangKode,
                   np.KodeNotaPengiriman, np.TanggalPenerimaan
            FROM pengiriman pg
            JOIN kandang k ON pg.KodeKandang = k.KodeKandang
            LEFT JOIN panen p ON pg.KodePanen = p.KodePanen
            LEFT JOIN staf s ON pg.KodeStaf = s.KodeStaf
            LEFT JOIN notapengiriman np ON pg.KodePengiriman = np.KodePengiriman
            WHERE k.KodePeternakan = :kodePeternakan
            ORDER BY pg.TanggalPengiriman DESC
        `, {
            replacements: { kodePeternakan },
            type: sequelize.QueryTypes.SELECT
        });

        res.json(pengirimans);
    } catch (error) {
        console.error('Get pengiriman error:', error);
        res.status(500).json({ error: 'Failed to get pengiriman' });
    }
});

// GET /api/panen/pengiriman/:id - Get single pengiriman
router.get('/pengiriman/:id', async (req, res) => {
    try {
        const kodePeternakan = req.user.kodePeternakan;

        const [pengiriman] = await sequelize.query(`
            SELECT pg.KodePengiriman, pg.KodePanen, pg.KodeKandang, pg.KodeStaf,
                   pg.TanggalPengiriman, pg.NamaPerusahaanPengiriman, pg.AlamatTujuan, pg.StatusPengiriman,
                   p.TanggalPanen, p.TotalBerat, p.TotalHarga,
                   s.NamaStaf
            FROM pengiriman pg
            JOIN kandang k ON pg.KodeKandang = k.KodeKandang
            LEFT JOIN panen p ON pg.KodePanen = p.KodePanen
            LEFT JOIN staf s ON pg.KodeStaf = s.KodeStaf
            WHERE pg.KodePengiriman = :id AND k.KodePeternakan = :kodePeternakan
        `, {
            replacements: { id: req.params.id, kodePeternakan },
            type: sequelize.QueryTypes.SELECT
        });

        if (!pengiriman) {
            return res.status(404).json({ error: 'Pengiriman not found' });
        }

        // Get nota pengiriman if exists
        const notaPengiriman = await sequelize.query(`
            SELECT KodeNotaPengiriman, TanggalPenerimaan
            FROM notapengiriman
            WHERE KodePengiriman = :id
        `, {
            replacements: { id: req.params.id },
            type: sequelize.QueryTypes.SELECT
        });

        res.json({ ...pengiriman, NotaPengiriman: notaPengiriman });
    } catch (error) {
        console.error('Get pengiriman error:', error);
        res.status(500).json({ error: 'Failed to get pengiriman' });
    }
});

// POST /api/panen/pengiriman - Create pengiriman
// Automatically creates NotaPengiriman with estimated reception date (+1 day)
// Tujuan pengiriman otomatis diisi ke single Processor (konfigurasi .env)
router.post('/pengiriman', async (req, res) => {
    let transaction;
    try {
        transaction = await sequelize.transaction();
        const kodePeternakan = req.user.kodePeternakan;
        const {
            kodePanen,
            kodeKandang,
            kodeStaf,
            tanggalPengiriman
        } = req.body;

        if (!kodePanen || !kodeKandang || !kodeStaf || !tanggalPengiriman) {
            await transaction.rollback();
            return res.status(400).json({ error: 'Panen, Kandang, Staf dan Tanggal Pengiriman wajib diisi' });
        }

        // Verify kandang belongs to this peternakan
        const kandang = await Kandang.findOne({
            where: { KodeKandang: kodeKandang, KodePeternakan: kodePeternakan },
            transaction
        });
        if (!kandang) {
            await transaction.rollback();
            return res.status(403).json({ error: 'Kandang not found or unauthorized' });
        }

        // Verify staf belongs to this peternakan
        const [stafOwnership] = await sequelize.query(`
            SELECT s.KodeStaf FROM staf s
            JOIN timkerja t ON s.KodeTim = t.KodeTim
            WHERE s.KodeStaf = :kodeStaf AND t.KodePeternakan = :kodePeternakan
        `, {
            replacements: { kodeStaf, kodePeternakan },
            type: Sequelize.QueryTypes.SELECT,
            transaction
        });
        if (!stafOwnership) {
            await transaction.rollback();
            return res.status(403).json({ error: 'Staf not found or unauthorized' });
        }

        // Validate TanggalPengiriman before inserting records
        const tanggalKirim = new Date(tanggalPengiriman);
        if (Number.isNaN(tanggalKirim.getTime())) {
            await transaction.rollback();
            return res.status(400).json({ error: 'Tanggal pengiriman tidak valid' });
        }
        tanggalKirim.setDate(tanggalKirim.getDate() + 1);
        const tanggalPenerimaan = tanggalKirim.toISOString().split('T')[0];

        // Verify panen exists and belongs to this kandang
        const panen = await Panen.findOne({
            where: { KodePanen: kodePanen, KodeKandang: kodeKandang },
            transaction
        });
        if (!panen) {
            await transaction.rollback();
            return res.status(400).json({ error: 'Panen not found for this kandang' });
        }

        // Generate codes for both Pengiriman and NotaPengiriman
        const kodePengiriman = await generateKodePengiriman(sequelize, transaction);
        const kodeNotaPengiriman = await generateKodeNotaPengiriman(sequelize, transaction);

        // Create Pengiriman — tujuan otomatis ke single Processor
        const pengiriman = await Pengiriman.create({
            KodePengiriman: kodePengiriman,
            KodePanen: kodePanen,
            KodeKandang: kodeKandang,
            KodeStaf: kodeStaf,
            TanggalPengiriman: tanggalPengiriman,
            NamaPerusahaanPengiriman: PROCESSOR_NAME,
            AlamatTujuan: PROCESSOR_ADDRESS,
            StatusPengiriman: 'MENUNGGU_KURIR'
        }, { transaction });

        // Auto-create NotaPengiriman (delivery note)
        const notaPengiriman = await NotaPengiriman.create({
            KodeNotaPengiriman: kodeNotaPengiriman,
            KodePengiriman: kodePengiriman,
            TanggalPenerimaan: tanggalPenerimaan
        }, { transaction });

        // Verify chain is ready for transfer (has PANEN block and not already TRANSFERRED)
        const [chainIdentity] = await sequelize.query(
            `SELECT StatusChain FROM blockchainidentity WHERE KodeCycle = :kodeCycle AND KodePeternakan = :kodePeternakan LIMIT 1`,
            { type: Sequelize.QueryTypes.SELECT, replacements: { kodeCycle: kandang.KodeCycle, kodePeternakan }, transaction }
        );
        if (chainIdentity && chainIdentity.StatusChain === 'TRANSFERRED') {
            await transaction.rollback();
            return res.status(409).json({ error: 'Chain untuk cycle ini sudah di-transfer ke Processor' });
        }
        const [panenBlock] = await sequelize.query(
            `SELECT IdBlock FROM ledger_peternakan WHERE KodeCycle = :kodeCycle AND KodePeternakan = :kodePeternakan AND TipeBlock IN ('PANEN','PANEN_DINI','GAGAL_PANEN') LIMIT 1`,
            { type: Sequelize.QueryTypes.SELECT, replacements: { kodeCycle: kandang.KodeCycle, kodePeternakan }, transaction }
        );
        if (!panenBlock) {
            await transaction.rollback();
            return res.status(400).json({ error: 'Belum ada blok PANEN pada cycle ini sebelum melakukan transfer pengiriman' });
        }

        // === BLOCKCHAIN: Create Transfer Block ===
        await blockchain.createTransferBlock(sequelize, {
            kodePeternakan,
            kodeCycle: kandang.KodeCycle,
            kodeKandang: kodeKandang,
            kodeNotaPengiriman: kodeNotaPengiriman,
            kodePengiriman: kodePengiriman,
            kodePanen: kodePanen,
            tanggalPengiriman: tanggalPengiriman,
            tanggalPenerimaan: tanggalPenerimaan,
            perusahaanPengiriman: PROCESSOR_NAME,
            alamatTujuan: PROCESSOR_ADDRESS,
            transaction
        });

        await transaction.commit();


        // ====================================================================
        // CROSS-DB AUTO SYNC: Notify Processor that shipment is on the way
        // This ensures Processor order status shows 'DIKIRIM' immediately.
        // Best-effort, non-blocking.
        // ====================================================================
        try {
            const procConn = getProcessorConnection();
            // Find Processor orders that match this peternakan and are CONFIRMED or PENDING
            if (kodePeternakan) {
                await procConn.query(
                    `UPDATE orders SET StatusOrder = 'DIKIRIM', UpdatedAt = NOW()
                     WHERE KodePeternakan = :kodePeternakan
                       AND StatusOrder IN ('PENDING', 'CONFIRMED')
                     ORDER BY CreatedAt ASC LIMIT 1`,
                    { type: Sequelize.QueryTypes.UPDATE, replacements: { kodePeternakan } }
                );
                console.log(`[Farm Pengiriman] Auto-updated Processor order for KodePeternakan ${kodePeternakan} to DIKIRIM`);
            }
        } catch (e) {
            console.warn('[Farm Pengiriman] Cross-DB Processor update failed (non-blocking):', e.message);
        }

        res.status(201).json({
            ...pengiriman.toJSON(),
            NotaPengiriman: notaPengiriman.toJSON()
        });
    } catch (error) {
        if (transaction) await transaction.rollback();
        console.error('Create pengiriman error:', error);
        // Blockchain integrity errors should return 409 (Conflict) so the UI can show a meaningful message
        if (error.message && error.message.startsWith('[Blockchain]')) {
            return res.status(409).json({ error: error.message });
        }
        res.status(500).json({ error: 'Failed to create pengiriman' });
    }
});

// PUT /api/panen/pengiriman/:id - Update pengiriman
router.put('/pengiriman/:id', async (req, res) => {
    try {
        const kodePeternakan = req.user.kodePeternakan;
        const { tanggalPengiriman, kodeStaf } = req.body;

        // Verify pengiriman belongs to this peternakan
        const [ownership] = await sequelize.query(`
            SELECT pg.KodePengiriman
            FROM pengiriman pg
            JOIN kandang k ON pg.KodeKandang = k.KodeKandang
            WHERE pg.KodePengiriman = :id AND k.KodePeternakan = :kodePeternakan
        `, {
            replacements: { id: req.params.id, kodePeternakan },
            type: sequelize.QueryTypes.SELECT
        });

        if (!ownership) {
            return res.status(404).json({ error: 'Pengiriman not found' });
        }

        if (kodeStaf) {
            const [stafOwnership] = await sequelize.query(`
                SELECT s.KodeStaf FROM staf s
                JOIN timkerja t ON s.KodeTim = t.KodeTim
                WHERE s.KodeStaf = :kodeStaf AND t.KodePeternakan = :kodePeternakan
            `, {
                replacements: { kodeStaf, kodePeternakan },
                type: Sequelize.QueryTypes.SELECT
            });
            if (!stafOwnership) {
                return res.status(403).json({ error: 'Staf not found or unauthorized' });
            }
        }

        if (tanggalPengiriman && Number.isNaN(new Date(tanggalPengiriman).getTime())) {
            return res.status(400).json({ error: 'Tanggal pengiriman tidak valid' });
        }

        const pengiriman = await Pengiriman.findByPk(req.params.id);

        await pengiriman.update({
            TanggalPengiriman: tanggalPengiriman || pengiriman.TanggalPengiriman,
            NamaPerusahaanPengiriman: PROCESSOR_NAME,
            AlamatTujuan: PROCESSOR_ADDRESS,
            KodeStaf: kodeStaf || pengiriman.KodeStaf
        });

        res.json({ success: true, data: pengiriman });
    } catch (error) {
        console.error('Update pengiriman error:', error);
        res.status(500).json({ error: 'Failed to update pengiriman' });
    }
});

// DELETE /api/panen/pengiriman/:id - Delete pengiriman
router.delete('/pengiriman/:id', async (req, res) => {
    let transaction;
    try {
        transaction = await sequelize.transaction();
        const kodePeternakan = req.user.kodePeternakan;

        // Verify ownership
        const [ownership] = await sequelize.query(`
            SELECT pg.KodePengiriman
            FROM pengiriman pg
            JOIN kandang k ON pg.KodeKandang = k.KodeKandang
            WHERE pg.KodePengiriman = :id AND k.KodePeternakan = :kodePeternakan
        `, {
            replacements: { id: req.params.id, kodePeternakan },
            type: sequelize.QueryTypes.SELECT
        });

        if (!ownership) {
            await transaction.rollback();
            return res.status(404).json({ error: 'Pengiriman not found' });
        }

        // Delete related nota pengiriman first
        await NotaPengiriman.destroy({
            where: { KodePengiriman: req.params.id },
            transaction
        });

        const pengiriman = await Pengiriman.findByPk(req.params.id);
        await pengiriman.destroy({ transaction });

        await transaction.commit();
        res.json({ success: true, message: 'Pengiriman deleted successfully' });
    } catch (error) {
        if (transaction) await transaction.rollback();
        console.error('Delete pengiriman error:', error);
        res.status(500).json({ error: 'Failed to delete pengiriman' });
    }
});

// =====================================================
// NOTA PENGIRIMAN ROUTES
// =====================================================

// POST /api/panen/pengiriman/:id/nota - Create nota pengiriman
router.post('/pengiriman/:id/nota', async (req, res) => {
    try {
        const kodePeternakan = req.user.kodePeternakan;
        const { tanggalPenerimaan } = req.body;

        // Verify pengiriman exists
        const [ownership] = await sequelize.query(`
            SELECT pg.KodePengiriman
            FROM pengiriman pg
            JOIN kandang k ON pg.KodeKandang = k.KodeKandang
            WHERE pg.KodePengiriman = :id AND k.KodePeternakan = :kodePeternakan
        `, {
            replacements: { id: req.params.id, kodePeternakan },
            type: sequelize.QueryTypes.SELECT
        });

        if (!ownership) {
            return res.status(404).json({ error: 'Pengiriman not found' });
        }

        const kodeNotaPengiriman = await generateKodeNotaPengiriman(sequelize);
        const nota = await NotaPengiriman.create({
            KodeNotaPengiriman: kodeNotaPengiriman,
            KodePengiriman: req.params.id,
            TanggalPenerimaan: tanggalPenerimaan || new Date()
        });

        res.status(201).json(nota);
        // NOTE: TRANSFER_PROCESSOR blockchain block is already created in POST /pengiriman
        // No need to create again here to avoid duplicate blocks in the chain
    } catch (error) {
        console.error('Create nota error:', error);
        res.status(500).json({ error: 'Failed to create nota pengiriman' });
    }
});

// =====================================================
// PANEN ROUTES
// =====================================================

// GET /api/panen - Get all panen
router.get('/', async (req, res) => {
    try {
        const kodePeternakan = req.user.kodePeternakan;

        const panens = await sequelize.query(`
            SELECT p.KodePanen, p.KodeKandang, p.TanggalPanen, p.TotalBerat, p.TotalHarga,
                   k.KodeTim, t.NamaTim,
                   d.BrandDOC, d.TipeAyam,
                   (SELECT COUNT(*) FROM pengiriman pg WHERE pg.KodePanen = p.KodePanen) AS JumlahPengiriman
            FROM panen p
            JOIN kandang k ON p.KodeKandang = k.KodeKandang
            LEFT JOIN timkerja t ON k.KodeTim = t.KodeTim
            LEFT JOIN doc d ON d.KodeKandang = k.KodeKandang
            WHERE k.KodePeternakan = :kodePeternakan
            ORDER BY p.TanggalPanen DESC
        `, {
            replacements: { kodePeternakan },
            type: sequelize.QueryTypes.SELECT
        });

        res.json(panens);
    } catch (error) {
        console.error('Get panen error:', error);
        res.status(500).json({ error: 'Failed to get panen' });
    }
});

// GET /api/panen/:id - Get single panen with pengiriman
router.get('/:id', async (req, res) => {
    try {
        const kodePeternakan = req.user.kodePeternakan;

        const [panen] = await sequelize.query(`
            SELECT p.KodePanen, p.KodeKandang, p.TanggalPanen, p.TotalBerat, p.TotalHarga
            FROM panen p
            JOIN kandang k ON p.KodeKandang = k.KodeKandang
            WHERE p.KodePanen = :id AND k.KodePeternakan = :kodePeternakan
        `, {
            replacements: { id: req.params.id, kodePeternakan },
            type: sequelize.QueryTypes.SELECT
        });

        if (!panen) {
            return res.status(404).json({ error: 'Panen not found' });
        }

        // Get related pengiriman
        const pengirimans = await sequelize.query(`
            SELECT pg.KodePengiriman, pg.TanggalPengiriman, pg.NamaPerusahaanPengiriman,
                   pg.AlamatTujuan, pg.KodeStaf, s.NamaStaf,
                   np.KodeNotaPengiriman, np.TanggalPenerimaan
            FROM pengiriman pg
            LEFT JOIN staf s ON pg.KodeStaf = s.KodeStaf
            LEFT JOIN notapengiriman np ON pg.KodePengiriman = np.KodePengiriman
            WHERE pg.KodePanen = :id
            ORDER BY pg.TanggalPengiriman DESC
        `, {
            replacements: { id: req.params.id },
            type: sequelize.QueryTypes.SELECT
        });

        res.json({ ...panen, Pengirimans: pengirimans });
    } catch (error) {
        console.error('Get panen error:', error);
        res.status(500).json({ error: 'Failed to get panen' });
    }
});

// POST /api/panen - Create panen
router.post('/', async (req, res) => {
    try {
        const kodePeternakan = req.user.kodePeternakan;
        const { kodeKandang, tanggalPanen, totalBerat, totalHarga } = req.body;

        if (!kodeKandang || !tanggalPanen) {
            return res.status(400).json({ error: 'Kandang dan tanggal panen wajib diisi' });
        }

        // Verify kandang
        const kandang = await verifyKandangOwnership(kodeKandang, kodePeternakan);
        if (!kandang) {
            return res.status(403).json({ error: 'Kandang not found or unauthorized' });
        }

        const transaction = await sequelize.transaction();
        try {
            const kodePanen = await generateKodePanen(sequelize, transaction);

            const panen = await Panen.create({
                KodePanen: kodePanen,
                KodeKandang: kodeKandang,
                TanggalPanen: tanggalPanen,
                TotalBerat: totalBerat || 0,
                TotalHarga: totalHarga || 0
            }, { transaction });

            // === BLOCKCHAIN: Create Harvest Block ===
            await blockchain.createHarvestBlock(sequelize, {
                kodePeternakan,
                kodeCycle: kandang.KodeCycle,
                kodeKandang: kodeKandang,
                kodePanen: kodePanen,
                tanggalPanen: tanggalPanen,
                totalBerat: totalBerat || 0,
                totalHarga: totalHarga || 0,
                transaction
            });

            await transaction.commit();
            res.status(201).json(panen);
        } catch (innerErr) {
            await transaction.rollback();
            throw innerErr;
        }
    } catch (error) {
        console.error('Create panen error:', error);
        res.status(500).json({ error: 'Failed to create panen' });
    }
});

// PUT /api/panen/:id - Update panen
router.put('/:id', async (req, res) => {
    try {
        const kodePeternakan = req.user.kodePeternakan;
        const { tanggalPanen, totalBerat, totalHarga } = req.body;

        const panen = await Panen.findOne({
            where: { KodePanen: req.params.id },
            include: [{
                model: Kandang,
                where: { KodePeternakan: kodePeternakan },
                required: true
            }],
            transaction
        });

        if (!panen) {
            return res.status(404).json({ error: 'Panen not found' });
        }

        await panen.update({
            TanggalPanen: tanggalPanen || panen.TanggalPanen,
            TotalBerat: totalBerat ?? panen.TotalBerat,
            TotalHarga: totalHarga ?? panen.TotalHarga
        });

        res.json({ success: true, data: panen });
    } catch (error) {
        console.error('Update panen error:', error);
        res.status(500).json({ error: 'Failed to update panen' });
    }
});

// DELETE /api/panen/:id - Delete panen
router.delete('/:id', async (req, res) => {
    let transaction;
    try {
        transaction = await sequelize.transaction();
        const kodePeternakan = req.user.kodePeternakan;

        const panen = await Panen.findOne({
            where: { KodePanen: req.params.id },
            include: [{
                model: Kandang,
                where: { KodePeternakan: kodePeternakan },
                required: true
            }],
            transaction
        });

        if (!panen) {
            await transaction.rollback();
            return res.status(404).json({ error: 'Panen not found' });
        }

        // Delete related nota pengiriman and pengiriman first
        await sequelize.query(`
            DELETE np FROM notapengiriman np
            JOIN pengiriman pg ON np.KodePengiriman = pg.KodePengiriman
            WHERE pg.KodePanen = :kodePanen
        `, { replacements: { kodePanen: req.params.id }, transaction });

        await Pengiriman.destroy({
            where: { KodePanen: req.params.id },
            transaction
        });

        await panen.destroy({ transaction });

        await transaction.commit();
        res.json({ success: true, message: 'Panen deleted successfully' });
    } catch (error) {
        if (transaction) await transaction.rollback();
        console.error('Delete panen error:', error);
        res.status(500).json({ error: 'Failed to delete panen' });
    }
});

module.exports = router;
