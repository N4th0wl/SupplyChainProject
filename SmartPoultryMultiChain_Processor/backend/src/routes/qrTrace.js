const express = require('express');
const router = express.Router();
const QRCode = require('qrcode');
const { Sequelize } = require('sequelize');
const { BlockchainIdentity, LedgerProcessor, Order, Produksi, Pengiriman, sequelize } = require('../models');
const crossChain = require('../config/crossChainDatabase');
const blockchain = require('../utils/blockchain');

// ============================================================================
// PUBLIC QR TRACEABILITY ENDPOINTS (No Auth Required)
// ============================================================================

router.get('/data/:kodeOrder', async (req, res) => {
    try {
        const { kodeOrder } = req.params;

        const order = await Order.findOne({ where: { KodeOrder: kodeOrder } });
        if (!order) {
            return res.status(404).json({ message: 'Produk tidak ditemukan.', found: false });
        }

        const identity = await BlockchainIdentity.findOne({ where: { IdOrder: order.IdOrder } });
        if (!identity) {
            return res.status(404).json({ message: 'Data blockchain belum tersedia untuk produk ini.', found: false });
        }

        const traceData = await blockchain.getTraceabilityData(sequelize, identity.IdIdentity);

        let unifiedData = null;
        try {
            unifiedData = await crossChain.getUnifiedChainByOrder(sequelize, identity.IdIdentity);
        } catch (e) {
            console.log('Unified data not available:', e.message);
        }

        const produksi = await Produksi.findOne({
            where: { IdOrder: order.IdOrder },
            order: [['CreatedAt', 'DESC']],
        });

        let pengiriman = null;
        if (produksi) {
            pengiriman = await Pengiriman.findOne({
                where: { IdProduksi: produksi.IdProduksi },
                order: [['CreatedAt', 'DESC']],
            });
        }

        // Fetch farm care data (feeding & medication) filtered by this order's farm cycle!
        let farmCare = null;
        try {
            const peternakanConn = crossChain.getPeternakanConnection();
            const kodeCycle = identity.KodeCycleFarm || unifiedData?.peternakanChain?.identity?.kodeCycle || null;
            if (peternakanConn && kodeCycle) {
                const cycleFilter = 'WHERE k.KodeCycle = :kodeCycle';
                const replacements = { kodeCycle };

                const feedData = await peternakanConn.query(`
                    SELECT pf.TanggalPemakaian, df.JumlahPakan, p.NamaPerlengkapan AS NamaPakan, p.Satuan
                    FROM pemakaianfeed pf
                    JOIN kandang k ON pf.KodeKandang = k.KodeKandang
                    JOIN detailfeed df ON pf.KodePemakaianFeed = df.KodePemakaianFeed
                    JOIN perlengkapan p ON df.KodePerlengkapan = p.KodePerlengkapan
                    ${cycleFilter}
                    ORDER BY pf.TanggalPemakaian DESC
                `, { type: Sequelize.QueryTypes.SELECT, replacements });

                const obatData = await peternakanConn.query(`
                    SELECT po.TanggalPenggunaan, po.JumlahObat, p.NamaPerlengkapan AS NamaObat, 
                           mo.JenisObat, mo.Dosis, mo.TanggalKadaluarsa, p.Satuan
                    FROM pemakaianobat po
                    JOIN kandang k ON po.KodeKandang = k.KodeKandang
                    JOIN masterobat mo ON po.KodePerlengkapan = mo.KodePerlengkapan
                    JOIN perlengkapan p ON po.KodePerlengkapan = p.KodePerlengkapan
                    ${cycleFilter}
                    ORDER BY po.TanggalPenggunaan DESC
                `, { type: Sequelize.QueryTypes.SELECT, replacements });

                farmCare = {
                    feeding: feedData.map(f => ({
                        tanggal: f.TanggalPemakaian,
                        namaPakan: f.NamaPakan,
                        jumlah: f.JumlahPakan,
                        satuan: f.Satuan,
                    })),
                    medication: obatData.map(o => ({
                        tanggal: o.TanggalPenggunaan,
                        namaObat: o.NamaObat,
                        jenisObat: o.JenisObat,
                        dosis: o.Dosis,
                        jumlah: o.JumlahObat,
                        satuan: o.Satuan,
                        kadaluarsa: o.TanggalKadaluarsa,
                    })),
                    summary: {
                        totalFeeding: feedData.length,
                        totalMedication: obatData.length,
                        feedTypes: [...new Set(feedData.map(f => f.NamaPakan))],
                        medicationTypes: [...new Set(obatData.map(o => o.JenisObat))],
                        usesAntibiotics: obatData.some(o => o.JenisObat?.toLowerCase().includes('antibiotik')),
                    },
                };
            }
        } catch (farmErr) {
            console.log('Farm care data not available:', farmErr.message);
        }

        const response = {
            found: true,
            product: {
                kodeOrder: order.KodeOrder,
                jenisAyam: order.JenisAyam,
                namaPeternakan: order.NamaPeternakan,
                alamatPeternakan: order.AlamatPeternakan,
                tanggalOrder: order.TanggalOrder,
                jumlahPesanan: order.JumlahPesanan,
                satuan: order.Satuan,
                statusOrder: order.StatusOrder,
            },
            farmCare,
            production: produksi ? {
                kodeProduksi: produksi.KodeProduksi,
                tanggalProduksi: produksi.TanggalProduksi,
                jenisAyam: produksi.JenisAyam,
                jumlahInput: produksi.JumlahInput,
                jumlahOutput: produksi.JumlahOutput,
                beratTotal: produksi.BeratTotal,
                varian: produksi.Varian,
                sertifikatHalal: produksi.SertifikatHalal,
                statusProduksi: produksi.StatusProduksi,
            } : null,
            shipment: pengiriman ? {
                kodePengiriman: pengiriman.KodePengiriman,
                tujuanPengiriman: pengiriman.TujuanPengiriman,
                namaPenerima: pengiriman.NamaPenerima,
                tanggalKirim: pengiriman.TanggalKirim,
                tanggalSampai: pengiriman.TanggalSampai,
                jumlahKirim: pengiriman.JumlahKirim,
                beratKirim: pengiriman.BeratKirim,
                metodePengiriman: pengiriman.MetodePengiriman,
                statusPengiriman: pengiriman.StatusPengiriman,
            } : null,
            blockchain: {
                processorChain: traceData ? {
                    kodeIdentity: traceData.chain.kodeIdentity,
                    statusChain: traceData.chain.statusChain,
                    totalBlocks: traceData.chain.totalBlocks,
                    genesisDate: traceData.chain.createdAt,
                    completedAt: traceData.chain.completedAt,
                    farmLink: traceData.chain.farmLink,
                    validation: traceData.validation,
                    timeline: traceData.timeline,
                    blocks: traceData.blocks.map(b => {
                        let payload = b.DataPayload;
                        if (typeof payload === 'string') {
                            try { payload = JSON.parse(payload); } catch (e) { /* */ }
                        }
                        return {
                            index: b.BlockIndex,
                            type: b.TipeBlock,
                            hash: b.CurrentHash,
                            previousHash: b.PreviousHash,
                            timestamp: b.CreatedAt,
                            status: b.StatusBlock,
                            data: payload,
                        };
                    }),
                } : null,
                unified: unifiedData ? {
                    supplyChainNodes: unifiedData.supplyChainNodes,
                    unifiedTimeline: unifiedData.unifiedTimeline.map(t => ({
                        node: t.node,
                        nodeLabel: t.nodeLabel,
                        nodeColor: t.nodeColor,
                        segment: t.segment,
                        segmentLabel: t.segmentLabel,
                        tipeBlock: t.TipeBlock,
                        hash: t.CurrentHash?.substring(0, 16),
                        timestamp: t.timestamp || t.CreatedAt,
                    })),
                    connectionStatus: unifiedData.connectionStatus,
                } : null,
            },
        };

        res.json(response);
    } catch (error) {
        console.error('QR Trace data error:', error);
        res.status(500).json({ message: 'Gagal mengambil data traceability.', found: false });
    }
});

router.get('/generate/:kodeOrder', async (req, res) => {
    try {
        const { kodeOrder } = req.params;

        const order = await Order.findOne({ where: { KodeOrder: kodeOrder } });
        if (!order) {
            return res.status(404).json({ message: 'Order tidak ditemukan.' });
        }

        const clientOrigin = req.query.origin || process.env.CLIENT_ORIGIN || 'http://localhost:5175';
        const traceUrl = `${clientOrigin}/trace/${kodeOrder}`;

        const qrDataUrl = await QRCode.toDataURL(traceUrl, {
            width: 400,
            margin: 2,
            color: {
                dark: '#0f172a',
                light: '#ffffff',
            },
            errorCorrectionLevel: 'H',
        });

        res.json({
            data: {
                kodeOrder: order.KodeOrder,
                jenisAyam: order.JenisAyam,
                namaPeternakan: order.NamaPeternakan,
                traceUrl,
                qrDataUrl,
            },
        });
    } catch (error) {
        console.error('QR generate error:', error);
        res.status(500).json({ message: 'Gagal membuat QR code.' });
    }
});

router.get('/orders', async (req, res) => {
    try {
        const orders = await Order.findAll({
            where: {
                StatusOrder: ['DITERIMA', 'SELESAI'],
            },
            include: [{
                model: BlockchainIdentity,
                as: 'blockchainIdentities',
                attributes: ['IdIdentity', 'KodeIdentity', 'StatusChain', 'TotalBlocks'],
            }],
            order: [['CreatedAt', 'DESC']],
        });

        const list = orders.map(o => ({
            idOrder: o.IdOrder,
            kodeOrder: o.KodeOrder,
            namaPeternakan: o.NamaPeternakan,
            jenisAyam: o.JenisAyam,
            jumlahPesanan: o.JumlahPesanan,
            satuan: o.Satuan,
            statusOrder: o.StatusOrder,
            tanggalOrder: o.TanggalOrder,
            hasBlockchain: o.blockchainIdentities && o.blockchainIdentities.length > 0,
            blockchain: o.blockchainIdentities?.[0] || null,
        }));

        res.json({ data: list });
    } catch (error) {
        console.error('QR orders list error:', error);
        res.status(500).json({ message: 'Gagal mengambil daftar order.' });
    }
});

module.exports = router;
