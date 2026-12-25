const express = require('express');
const router = express.Router();
const { Pengiriman, NotaPengiriman, Produksi, Order, BlockchainIdentity, sequelize } = require('../models');
const { generateKodePengiriman, generateKodeBlock } = require('../utils/codeGenerator');
const { createTransferToRetailBlock } = require('../utils/blockchain');
const { authMiddleware, adminOnly } = require('../middlewares/auth');
const { getRetailerConnection, getKurirConnection } = require('../config/crossChainDatabase');
const { Sequelize } = require('sequelize');

// GET /api/pengiriman
router.get('/', authMiddleware, async (req, res) => {
    try {
        const pengirimanList = await Pengiriman.findAll({
            include: [
                { model: Produksi, as: 'produksi', attributes: ['KodeProduksi', 'JenisAyam', 'IdOrder'] },
                { model: NotaPengiriman, as: 'nota' },
            ],
            order: [['CreatedAt', 'DESC']],
        });
        res.json({ data: pengirimanList });
    } catch (error) {
        console.error('Get pengiriman error:', error);
        res.status(500).json({ message: 'Gagal mengambil data pengiriman.' });
    }
});

// GET /api/pengiriman/retailers — fetch retailers from retailer database (cross-chain)
router.get('/retailers', authMiddleware, async (req, res) => {
    try {
        const retailerConn = getRetailerConnection();
        if (!retailerConn) {
            return res.json({ data: [] });
        }
        const retailers = await retailerConn.query(
            'SELECT IdRetailer, KodeRetailer, NamaRetailer, AlamatRetailer, KontakRetailer FROM retailer ORDER BY NamaRetailer',
            { type: Sequelize.QueryTypes.SELECT }
        );
        res.json({ data: retailers });
    } catch (error) {
        console.error('Get retailers error:', error);
        res.json({ data: [] });
    }
});

// GET /api/pengiriman/kurir-tracking — get Kurir Leg 2 tracking info (cross-chain)
router.get('/kurir-tracking', authMiddleware, async (req, res) => {
    try {
        const kurirConn = getKurirConnection();
        if (!kurirConn) {
            return res.json({ data: [] });
        }

        // Find all Kurir shipments that reference Processor's KodePengiriman
        const trackingData = await kurirConn.query(
            `SELECT p.KodePengiriman AS KodePengirimanKurir,
                    p.ReferensiEksternal AS KodePengirimanProcessor,
                    p.StatusPengiriman AS StatusKurir,
                    p.TanggalPickup,
                    p.AsalPengirim,
                    p.TujuanPenerima AS TujuanKurir,
                    p.AlamatTujuan,
                    p.KeteranganPengiriman,
                    k.NamaKurir,
                    k.NoTelp AS KontakKurir,
                    btt.KodeBukti,
                    btt.TanggalTerima AS TanggalPickupBukti,
                    btt.NamaPengirim AS NamaPengirimBukti,
                    btt.NamaPenerima AS NamaPenerimaBukti,
                    btt.JumlahBarang,
                    btt.BeratTotal,
                    npk.KodeNota AS KodeNotaKurir,
                    npk.TanggalSampai,
                    npk.NamaPenerima AS PenerimaAkhir,
                    npk.KondisiBarang,
                    npk.Keterangan AS KeteranganNota
             FROM pengiriman p
             LEFT JOIN kurir k ON p.KodeKurir = k.KodeKurir
             LEFT JOIN buktitandaterima btt ON btt.KodePengiriman = p.KodePengiriman
             LEFT JOIN notapengirimankurir npk ON npk.KodePengiriman = p.KodePengiriman
             WHERE p.TipePengiriman = 'PROCESSOR_TO_RETAILER'
               AND p.ReferensiEksternal IS NOT NULL
             ORDER BY p.KodePengiriman DESC`,
            { type: Sequelize.QueryTypes.SELECT }
        );

        res.json({ data: trackingData });
    } catch (error) {
        console.error('Get kurir tracking error:', error);
        res.json({ data: [] });
    }
});

// POST /api/pengiriman — create shipment (creates TRANSFER_TO_RETAIL block)
// The blockchain data goes to Kurir Leg 2 first, then to Retailer
router.post('/', authMiddleware, adminOnly, async (req, res) => {
    const t = await sequelize.transaction();
    try {
        const {
            idProduksi, tujuanPengiriman, namaPenerima, kontakPenerima,
            tanggalKirim, jumlahKirim, beratKirim, metodePengiriman, namaEkspedisi, catatan,
            kodeRetailer, namaRetailer, alamatRetailer,
        } = req.body;

        const qtyKirim = Number(jumlahKirim);
        if (!idProduksi || !tujuanPengiriman || !namaPenerima || !tanggalKirim || !Number.isFinite(qtyKirim) || qtyKirim <= 0) {
            await t.rollback();
            return res.status(400).json({ message: 'Data pengiriman tidak lengkap atau jumlah kirim tidak valid.' });
        }

        const produksi = await Produksi.findByPk(idProduksi, { transaction: t, lock: t.LOCK.UPDATE });
        if (!produksi) {
            await t.rollback();
            return res.status(404).json({ message: 'Batch produksi tidak ditemukan.' });
        }
        if (!['LULUS_QC', 'SELESAI'].includes(produksi.StatusProduksi)) {
            await t.rollback();
            return res.status(400).json({ message: `Batch produksi ${produksi.KodeProduksi} belum LULUS_QC (status saat ini: ${produksi.StatusProduksi}).` });
        }

        const [shippedRow] = await sequelize.query(
            `SELECT COALESCE(SUM(JumlahKirim), 0) AS totalShipped FROM pengiriman WHERE IdProduksi = :idProduksi AND StatusPengiriman != 'GAGAL'`,
            { type: Sequelize.QueryTypes.SELECT, replacements: { idProduksi }, transaction: t }
        );
        const alreadyShipped = Number(shippedRow?.totalShipped || 0);
        const availableStock = Number(produksi.JumlahOutput || 0) - alreadyShipped;
        if (qtyKirim > availableStock) {
            await t.rollback();
            return res.status(400).json({ message: `Stok produksi tidak mencukupi. Tersedia: ${availableStock}, diminta: ${qtyKirim}.` });
        }

        const kodePengiriman = await generateKodePengiriman(sequelize, t);
        const pengiriman = await Pengiriman.create({
            KodePengiriman: kodePengiriman,
            IdProduksi: idProduksi,
            TujuanPengiriman: tujuanPengiriman,
            NamaPenerima: namaPenerima,
            KontakPenerima: kontakPenerima || null,
            TanggalKirim: tanggalKirim,
            JumlahKirim: qtyKirim,
            BeratKirim: beratKirim || 0,
            MetodePengiriman: metodePengiriman || 'DIANTAR',
            NamaEkspedisi: namaEkspedisi || null,
            StatusPengiriman: 'DIKIRIM',
            Catatan: catatan || null,
        }, { transaction: t });

        // Create TRANSFER_TO_RETAIL blockchain block
        const identity = await BlockchainIdentity.findOne({
            where: { IdOrder: produksi.IdOrder },
            transaction: t,
        });

        if (identity) {
            const kodeBlock = await generateKodeBlock(sequelize, t);
            await createTransferToRetailBlock(sequelize, {
                idIdentity: identity.IdIdentity,
                idOrder: produksi.IdOrder,
                idProduksi: idProduksi,
                kodeBlock,
                kodePengiriman,
                kodeProduksi: produksi.KodeProduksi,
                tujuanPengiriman,
                namaPenerima,
                jumlahKirim: qtyKirim,
                beratKirim: beratKirim || 0,
                metodePengiriman: metodePengiriman || 'DIANTAR',
                tanggalKirim,
                transaction: t,
            });
        }

        // Only mark SELESAI when remaining unshipped stock reaches 0
        if (availableStock - qtyKirim <= 0) {
            await produksi.update({ StatusProduksi: 'SELESAI' }, { transaction: t });
            const [unfinishedRow] = await sequelize.query(
                `SELECT COUNT(*) AS cnt FROM produksi WHERE IdOrder = :idOrder AND IdProduksi != :idProduksi AND StatusProduksi IN ('PROSES', 'QUALITY_CHECK', 'LULUS_QC')`,
                { type: Sequelize.QueryTypes.SELECT, replacements: { idOrder: produksi.IdOrder, idProduksi }, transaction: t }
            );
            if (!unfinishedRow || Number(unfinishedRow.cnt) === 0) {
                await Order.update(
                    { StatusOrder: 'SELESAI' },
                    { where: { IdOrder: produksi.IdOrder }, transaction: t }
                );
            }
        }

        await t.commit();

        // ====================================================================
        // CROSS-DB AUTO SYNC: Update Retailer order to DIKIRIM
        // so Retailer can see the shipment is being prepared and sent.
        // Best-effort, non-blocking.
        // ====================================================================
        try {
            const retailerConn = getRetailerConnection();
            if (retailerConn) {
                const recipientName = namaPenerima || namaRetailer || '';
                const [retOrder] = await retailerConn.query(
                    `SELECT o.IdOrder, o.KodeOrder FROM orders o
                     LEFT JOIN retailer r ON o.IdRetailer = r.IdRetailer
                     WHERE r.NamaRetailer = :namaRetailer
                       AND o.StatusOrder IN ('PENDING', 'CONFIRMED', 'DIPROSES')
                     ORDER BY o.CreatedAt ASC LIMIT 1`,
                    { type: Sequelize.QueryTypes.SELECT, replacements: { namaRetailer: recipientName } }
                );

                if (retOrder) {
                    await retailerConn.query(
                        `UPDATE orders SET StatusOrder = 'DIKIRIM', UpdatedAt = NOW() WHERE IdOrder = :idOrder`,
                        { type: Sequelize.QueryTypes.UPDATE, replacements: { idOrder: retOrder.IdOrder } }
                    );
                    console.log(`[Processor Pengiriman] Auto-updated Retailer order ${retOrder.KodeOrder} to DIKIRIM`);
                }
            }
        } catch (syncErr) {
            console.warn('[Processor Pengiriman] Cross-DB Retailer update failed (non-blocking):', syncErr.message);
        }

        res.status(201).json({ message: 'Pengiriman berhasil dicatat. Menunggu kurir menerima permintaan pengiriman.', data: pengiriman });
    } catch (error) {
        await t.rollback();
        console.error('Create pengiriman error:', error);
        res.status(500).json({ message: 'Gagal mencatat pengiriman.' });
    }
});

// PUT /api/pengiriman/:id
router.put('/:id', authMiddleware, async (req, res) => {
    try {
        const pengiriman = await Pengiriman.findByPk(req.params.id);
        if (!pengiriman) return res.status(404).json({ message: 'Pengiriman tidak ditemukan.' });

        const { statusPengiriman, tanggalSampai, catatan } = req.body;
        await pengiriman.update({
            StatusPengiriman: statusPengiriman || pengiriman.StatusPengiriman,
            TanggalSampai: tanggalSampai || pengiriman.TanggalSampai,
            Catatan: catatan !== undefined ? catatan : pengiriman.Catatan,
        });

        res.json({ message: 'Pengiriman berhasil diperbarui.', data: pengiriman });
    } catch (error) {
        console.error('Update pengiriman error:', error);
        res.status(500).json({ message: 'Gagal memperbarui pengiriman.' });
    }
});

module.exports = router;
