// ============================================================================
// CROSS-CHAIN DATABASE CONNECTIONS - Read-only access to Kurir, Processor & Retailer DBs
// ============================================================================
// This module allows the Peternakan admin to read blockchain data from
// the Kurir, Processor, and Retailer databases for unified monitoring.
// ============================================================================

require('dotenv').config();
const { Sequelize } = require('sequelize');
const blockchainHelper = require('../utils/blockchainHelper');

const GENESIS_PREV_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

let kurirSequelize = null;
let processorSequelize = null;
let retailerSequelize = null;

// ============================================================================
// CONNECTION HELPERS
// ============================================================================

function getKurirConnection() {
    if (kurirSequelize) return kurirSequelize;

    if (process.env.KURIR_MYSQL_URL) {
        kurirSequelize = new Sequelize(process.env.KURIR_MYSQL_URL, {
            dialect: 'mysql',
            timezone: '+07:00',
            logging: false,
            pool: { max: 3, min: 0, acquire: 15000, idle: 10000 },
            define: { timestamps: false, freezeTableName: true }
        });
    } else {
        kurirSequelize = new Sequelize(
            process.env.KURIR_DB_NAME || 'smartpoultry_kurir',
            process.env.KURIR_DB_USER || 'root',
            process.env.KURIR_DB_PASSWORD || '',
            {
                host: process.env.KURIR_DB_HOST || 'localhost',
                port: process.env.KURIR_DB_PORT || 3306,
                dialect: 'mysql',
                timezone: '+07:00',
                logging: false,
                pool: { max: 3, min: 0, acquire: 15000, idle: 10000 },
                define: { timestamps: false, freezeTableName: true }
            }
        );
    }

    return kurirSequelize;
}

function getProcessorConnection() {
    if (processorSequelize) return processorSequelize;

    if (process.env.PROCESSOR_MYSQL_URL) {
        processorSequelize = new Sequelize(process.env.PROCESSOR_MYSQL_URL, {
            dialect: 'mysql',
            timezone: '+07:00',
            logging: false,
            pool: { max: 3, min: 0, acquire: 15000, idle: 10000 },
            define: { timestamps: false, freezeTableName: true }
        });
    } else {
        processorSequelize = new Sequelize(
            process.env.PROCESSOR_DB_NAME || 'smartpoultry_processor',
            process.env.PROCESSOR_DB_USER || 'root',
            process.env.PROCESSOR_DB_PASSWORD || '',
            {
                host: process.env.PROCESSOR_DB_HOST || 'localhost',
                port: process.env.PROCESSOR_DB_PORT || 3306,
                dialect: 'mysql',
                timezone: '+07:00',
                logging: false,
                pool: { max: 3, min: 0, acquire: 15000, idle: 10000 },
                define: { timestamps: false, freezeTableName: true }
            }
        );
    }

    return processorSequelize;
}

function getRetailerConnection() {
    if (retailerSequelize) return retailerSequelize;

    if (process.env.RETAILER_MYSQL_URL) {
        retailerSequelize = new Sequelize(process.env.RETAILER_MYSQL_URL, {
            dialect: 'mysql',
            timezone: '+07:00',
            logging: false,
            pool: { max: 3, min: 0, acquire: 15000, idle: 10000 },
            define: { timestamps: false, freezeTableName: true }
        });
    } else {
        retailerSequelize = new Sequelize(
            process.env.RETAILER_DB_NAME || 'smartpoultry_retailer',
            process.env.RETAILER_DB_USER || 'root',
            process.env.RETAILER_DB_PASSWORD || '',
            {
                host: process.env.RETAILER_DB_HOST || 'localhost',
                port: process.env.RETAILER_DB_PORT || 3306,
                dialect: 'mysql',
                timezone: '+07:00',
                logging: false,
                pool: { max: 3, min: 0, acquire: 15000, idle: 10000 },
                define: { timestamps: false, freezeTableName: true }
            }
        );
    }

    return retailerSequelize;
}

// ============================================================================
// CONNECTION TEST
// ============================================================================

async function testKurirConnection() {
    try {
        const conn = getKurirConnection();
        await conn.authenticate();
        return true;
    } catch (error) {
        console.warn('⚠️ Cross-chain: Kurir DB not available -', error.message);
        return false;
    }
}

async function testProcessorConnection() {
    try {
        const conn = getProcessorConnection();
        await conn.authenticate();
        return true;
    } catch (error) {
        console.warn('⚠️ Cross-chain: Processor DB not available -', error.message);
        return false;
    }
}

async function testRetailerConnection() {
    try {
        const conn = getRetailerConnection();
        await conn.authenticate();
        return true;
    } catch (error) {
        console.warn('⚠️ Cross-chain: Retailer DB not available -', error.message);
        return false;
    }
}

async function testAllConnections() {
    const [kurir, processor, retailer] = await Promise.all([
        testKurirConnection(),
        testProcessorConnection(),
        testRetailerConnection()
    ]);
    return { kurir, processor, retailer };
}

// ============================================================================
// KURIR BLOCKCHAIN DATA
// ============================================================================

async function getAllKurirChains() {
    try {
        const conn = getKurirConnection();
        const chains = await conn.query(
            `SELECT bi.KodeIdentity, bi.KodePerusahaan, bi.KodePengiriman,
                    bi.GenesisHash, bi.LatestBlockHash, bi.TotalBlocks,
                    bi.StatusChain, bi.CreatedAt, bi.CompletedAt,
                    bi.UpstreamChainHash, bi.UpstreamNodeType, bi.UpstreamCycleId,
                    pk.NamaPerusahaan, pk.AlamatPerusahaan,
                    p.AsalPengirim, p.TujuanPenerima, p.StatusPengiriman, p.TipePengiriman,
                    (SELECT COUNT(*) FROM ledger_kurir lk WHERE lk.KodePengiriman = bi.KodePengiriman) AS ActualBlockCount
             FROM blockchainidentity bi
             LEFT JOIN perusahaankurir pk ON bi.KodePerusahaan = pk.KodePerusahaan
             LEFT JOIN pengiriman p ON bi.KodePengiriman = p.KodePengiriman
             ORDER BY bi.CreatedAt DESC`,
            { type: Sequelize.QueryTypes.SELECT }
        );
        return chains;
    } catch (error) {
        console.error('Cross-chain: Failed to get Kurir chains -', error.message);
        return [];
    }
}

async function getKurirBlocks(kodePengiriman) {
    try {
        const conn = getKurirConnection();
        const blocks = await conn.query(
            `SELECT KodeBlock, BlockIndex, TipeBlock, PreviousHash, CurrentHash,
                    DataPayload, Nonce, StatusBlock, CreatedAt, ValidatedAt, KodePengiriman
             FROM ledger_kurir
             WHERE KodePengiriman = :kodePengiriman
             ORDER BY BlockIndex ASC`,
            { type: Sequelize.QueryTypes.SELECT, replacements: { kodePengiriman } }
        );

        return blocks.map(b => {
            let payload = b.DataPayload;
            if (typeof payload === 'string') {
                try { payload = JSON.parse(payload); } catch (e) { /* noop */ }
            }
            return { ...b, DataPayload: payload };
        });
    } catch (error) {
        console.error('Cross-chain: Failed to get Kurir blocks -', error.message);
        return [];
    }
}

async function validateKurirChain(kodePengiriman) {
    try {
        const conn = getKurirConnection();

        const [identity] = await conn.query(
            `SELECT UpstreamChainHash FROM blockchainidentity
             WHERE KodePengiriman = :kodePengiriman LIMIT 1`,
            { type: Sequelize.QueryTypes.SELECT, replacements: { kodePengiriman } }
        );

        const blocks = await conn.query(
            `SELECT BlockIndex, CurrentHash, PreviousHash, TipeBlock
             FROM ledger_kurir
             WHERE KodePengiriman = :kodePengiriman
             ORDER BY BlockIndex ASC`,
            { type: Sequelize.QueryTypes.SELECT, replacements: { kodePengiriman } }
        );

        if (blocks.length === 0) {
            return { valid: false, message: 'No blocks found in Kurir chain', totalBlocks: 0 };
        }

        let expectedPrevHash = (identity && identity.UpstreamChainHash) ? identity.UpstreamChainHash : GENESIS_PREV_HASH;
        const upstreamLinked = !!(identity && identity.UpstreamChainHash);
        const hasLinkUpstreamBlock = blocks.some(b => b.TipeBlock === 'LINK_UPSTREAM');

        for (let i = 0; i < blocks.length; i++) {
            if (i === 0 && blocks[i].PreviousHash === GENESIS_PREV_HASH && hasLinkUpstreamBlock) {
                expectedPrevHash = blocks[i].CurrentHash;
                continue;
            }
            if (blocks[i].PreviousHash !== expectedPrevHash) {
                return {
                    valid: false,
                    message: `Kurir chain broken at block ${i}: PreviousHash mismatch`,
                    blockIndex: i,
                    totalBlocks: blocks.length,
                    upstreamLinked
                };
            }
            expectedPrevHash = blocks[i].CurrentHash;
        }

        return {
            valid: true,
            message: 'Kurir chain integrity verified ✓',
            totalBlocks: blocks.length,
            upstreamLinked,
            upstreamHash: identity?.UpstreamChainHash || null
        };
    } catch (error) {
        console.error('Cross-chain: Kurir validation error -', error.message);
        return { valid: false, message: 'Cannot connect to Kurir database', totalBlocks: 0 };
    }
}

// ============================================================================
// PROCESSOR BLOCKCHAIN DATA
// ============================================================================

async function getAllProcessorChains() {
    try {
        const conn = getProcessorConnection();
        const chains = await conn.query(
            `SELECT bi.IdIdentity, bi.KodeIdentity, bi.IdOrder,
                    bi.GenesisHash, bi.LatestBlockHash, bi.TotalBlocks,
                    bi.StatusChain, bi.CreatedAt, bi.CompletedAt,
                    bi.KodeCycleFarm, bi.KodePeternakan, bi.FarmLastBlockHash,
                    o.KodeOrder, o.NamaPeternakan, o.JenisAyam, o.TanggalOrder,
                    (SELECT COUNT(*) FROM ledger_processor lp WHERE lp.IdIdentity = bi.IdIdentity) AS ActualBlockCount
             FROM blockchainidentity bi
             LEFT JOIN orders o ON bi.IdOrder = o.IdOrder
             ORDER BY bi.CreatedAt DESC`,
            { type: Sequelize.QueryTypes.SELECT }
        );
        return chains;
    } catch (error) {
        console.error('Cross-chain: Failed to get Processor chains -', error.message);
        return [];
    }
}

async function getProcessorBlocks(idIdentity) {
    try {
        const conn = getProcessorConnection();
        const blocks = await conn.query(
            `SELECT IdBlock, KodeBlock, BlockIndex, TipeBlock, PreviousHash, CurrentHash,
                    DataPayload, Nonce, StatusBlock, CreatedAt, ValidatedAt
             FROM ledger_processor
             WHERE IdIdentity = :idIdentity
             ORDER BY BlockIndex ASC`,
            { type: Sequelize.QueryTypes.SELECT, replacements: { idIdentity } }
        );

        return blocks.map(b => {
            let payload = b.DataPayload;
            if (typeof payload === 'string') {
                try { payload = JSON.parse(payload); } catch (e) { /* noop */ }
            }
            return { ...b, DataPayload: payload };
        });
    } catch (error) {
        console.error('Cross-chain: Failed to get Processor blocks -', error.message);
        return [];
    }
}

async function validateProcessorChain(idIdentity) {
    try {
        const conn = getProcessorConnection();

        const [identity] = await conn.query(
            `SELECT FarmLastBlockHash FROM blockchainidentity
             WHERE IdIdentity = :idIdentity LIMIT 1`,
            { type: Sequelize.QueryTypes.SELECT, replacements: { idIdentity } }
        );

        const blocks = await conn.query(
            `SELECT BlockIndex, CurrentHash, PreviousHash, TipeBlock
             FROM ledger_processor
             WHERE IdIdentity = :idIdentity
             ORDER BY BlockIndex ASC`,
            { type: Sequelize.QueryTypes.SELECT, replacements: { idIdentity } }
        );

        if (blocks.length === 0) {
            return { valid: false, message: 'No blocks found in Processor chain', totalBlocks: 0 };
        }

        let expectedPrevHash = (identity && identity.FarmLastBlockHash) ? identity.FarmLastBlockHash : GENESIS_PREV_HASH;
        const upstreamLinked = !!(identity && identity.FarmLastBlockHash);

        for (let i = 0; i < blocks.length; i++) {
            if (blocks[i].PreviousHash !== expectedPrevHash) {
                return {
                    valid: false,
                    message: `Processor chain broken at block ${i}: PreviousHash mismatch`,
                    blockIndex: i,
                    totalBlocks: blocks.length,
                    upstreamLinked
                };
            }
            expectedPrevHash = blocks[i].CurrentHash;
        }

        return {
            valid: true,
            message: 'Processor chain integrity verified ✓',
            totalBlocks: blocks.length,
            upstreamLinked,
            upstreamHash: identity?.FarmLastBlockHash || null
        };
    } catch (error) {
        console.error('Cross-chain: Processor validation error -', error.message);
        return { valid: false, message: 'Cannot connect to Processor database', totalBlocks: 0 };
    }
}

// ============================================================================
// RETAILER BLOCKCHAIN DATA
// ============================================================================

async function getAllRetailerChains() {
    try {
        const conn = getRetailerConnection();
        const chains = await conn.query(
            `SELECT bi.IdIdentity, bi.KodeIdentity, bi.IdOrder, bi.IdRetailer,
                    bi.KodeProcessor, bi.KodePengirimanKurir, bi.KurirLastBlockHash,
                    bi.GenesisHash, bi.LatestBlockHash, bi.TotalBlocks,
                    bi.StatusChain, bi.CreatedAt, bi.CompletedAt,
                    o.KodeOrder, o.NamaProcessor, o.NamaProduk, o.TanggalOrder,
                    r.NamaRetailer, r.AlamatRetailer,
                    (SELECT COUNT(*) FROM ledger_retailer lr WHERE lr.IdIdentity = bi.IdIdentity) AS ActualBlockCount
             FROM blockchainidentity bi
             LEFT JOIN orders o ON bi.IdOrder = o.IdOrder
             LEFT JOIN retailer r ON bi.IdRetailer = r.IdRetailer
             ORDER BY bi.CreatedAt DESC`,
            { type: Sequelize.QueryTypes.SELECT }
        );
        return chains;
    } catch (error) {
        console.error('Cross-chain: Failed to get Retailer chains -', error.message);
        return [];
    }
}

async function getRetailerBlocks(idIdentity) {
    try {
        const conn = getRetailerConnection();
        const blocks = await conn.query(
            `SELECT IdBlock, KodeBlock, BlockIndex, TipeBlock, PreviousHash, CurrentHash,
                    DataPayload, Nonce, StatusBlock, CreatedAt, ValidatedAt
             FROM ledger_retailer
             WHERE IdIdentity = :idIdentity
             ORDER BY BlockIndex ASC`,
            { type: Sequelize.QueryTypes.SELECT, replacements: { idIdentity } }
        );

        return blocks.map(b => {
            let payload = b.DataPayload;
            if (typeof payload === 'string') {
                try { payload = JSON.parse(payload); } catch (e) { /* noop */ }
            }
            return { ...b, DataPayload: payload };
        });
    } catch (error) {
        console.error('Cross-chain: Failed to get Retailer blocks -', error.message);
        return [];
    }
}

async function validateRetailerChain(idIdentity) {
    try {
        const conn = getRetailerConnection();

        const [identity] = await conn.query(
            `SELECT KurirLastBlockHash, ProcessorLastBlockHash FROM blockchainidentity
             WHERE IdIdentity = :idIdentity LIMIT 1`,
            { type: Sequelize.QueryTypes.SELECT, replacements: { idIdentity } }
        );

        const blocks = await conn.query(
            `SELECT BlockIndex, CurrentHash, PreviousHash, TipeBlock
             FROM ledger_retailer
             WHERE IdIdentity = :idIdentity
             ORDER BY BlockIndex ASC`,
            { type: Sequelize.QueryTypes.SELECT, replacements: { idIdentity } }
        );

        if (blocks.length === 0) {
            return { valid: false, message: 'No blocks found in Retailer chain', totalBlocks: 0 };
        }

        const upstreamHash = identity?.KurirLastBlockHash || identity?.ProcessorLastBlockHash || null;
        let expectedPrevHash = upstreamHash || GENESIS_PREV_HASH;
        const upstreamLinked = !!upstreamHash;

        for (let i = 0; i < blocks.length; i++) {
            if (blocks[i].PreviousHash !== expectedPrevHash) {
                return {
                    valid: false,
                    message: `Retailer chain broken at block ${i}: PreviousHash mismatch`,
                    blockIndex: i,
                    totalBlocks: blocks.length,
                    upstreamLinked
                };
            }
            expectedPrevHash = blocks[i].CurrentHash;
        }

        return {
            valid: true,
            message: 'Retailer chain integrity verified ✓',
            totalBlocks: blocks.length,
            upstreamLinked,
            upstreamHash
        };
    } catch (error) {
        console.error('Cross-chain: Retailer validation error -', error.message);
        return { valid: false, message: 'Cannot connect to Retailer database', totalBlocks: 0 };
    }
}

// ============================================================================
// UNIFIED CROSS-CHAIN VIEW
// Full supply chain: Peternakan → Kurir Leg 1 → Processor → Kurir Leg 2 → Retailer
// ============================================================================

async function getUnifiedChainByCycle(sequelizePeternakan, kodeCycle) {
    const result = {
        peternakanChain: null,
        kurirLeg1Chain: null,
        processorChain: null,
        kurirLeg2Chain: null,
        retailerChain: null,
        unifiedTimeline: [],
        supplyChainNodes: [],
        connectionStatus: { kurir: false, processor: false, retailer: false }
    };

    // ── SEGMENT 1: Peternakan chain (local DB) ──
    try {
        const [identity] = await sequelizePeternakan.query(
            `SELECT bi.*, p.NamaPeternakan, p.LokasiPeternakan
             FROM blockchainidentity bi
             JOIN peternakan p ON bi.KodePeternakan = p.KodePeternakan
             WHERE bi.KodeCycle = :kodeCycle`,
            { type: sequelizePeternakan.QueryTypes.SELECT, replacements: { kodeCycle } }
        );

        if (identity) {
            const blocks = await sequelizePeternakan.query(
                `SELECT KodeBlock, BlockIndex, TipeBlock, PreviousHash, CurrentHash,
                        DataPayload, Nonce, StatusBlock, CreatedAt, ValidatedAt, KodeKandang
                 FROM ledger_peternakan
                 WHERE KodeCycle = :kodeCycle
                 ORDER BY BlockIndex ASC`,
                { type: sequelizePeternakan.QueryTypes.SELECT, replacements: { kodeCycle } }
            );

            const parsedBlocks = blocks.map(b => {
                let payload = b.DataPayload;
                if (typeof payload === 'string') {
                    try { payload = JSON.parse(payload); } catch (e) { /* noop */ }
                }
                return { ...b, DataPayload: payload };
            });

            result.peternakanChain = {
                identity: {
                    kodeIdentity: identity.KodeIdentity,
                    kodePeternakan: identity.KodePeternakan,
                    kodeCycle: identity.KodeCycle,
                    namaPeternakan: identity.NamaPeternakan,
                    lokasi: identity.LokasiPeternakan,
                    statusChain: identity.StatusChain,
                    totalBlocks: identity.TotalBlocks,
                    genesisHash: identity.GenesisHash,
                    latestBlockHash: identity.LatestBlockHash,
                    createdAt: identity.CreatedAt
                },
                blocks: parsedBlocks
            };
        }
    } catch (error) {
        console.error('Unified chain: Peternakan error -', error.message);
    }

    // ── SEGMENT 2: Kurir Leg 1 — Farm to Processor (cross-DB) ──
    try {
        result.connectionStatus.kurir = await testKurirConnection();
        if (result.connectionStatus.kurir) {
            const conn = getKurirConnection();

            const kurirChains = await conn.query(
                `SELECT bi.*, pk.NamaPerusahaan, pk.AlamatPerusahaan,
                        p.AsalPengirim, p.TujuanPenerima, p.TipePengiriman, p.KodePengiriman AS PengKode
                 FROM blockchainidentity bi
                 LEFT JOIN perusahaankurir pk ON bi.KodePerusahaan = pk.KodePerusahaan
                 LEFT JOIN pengiriman p ON bi.KodePengiriman = p.KodePengiriman
                 WHERE bi.UpstreamCycleId = :kodeCycle
                   AND (p.TipePengiriman = 'FARM_TO_PROCESSOR' OR p.TipePengiriman IS NULL)
                 ORDER BY bi.CreatedAt ASC`,
                { type: Sequelize.QueryTypes.SELECT, replacements: { kodeCycle } }
            );

            if (kurirChains.length > 0) {
                const kurirChain = kurirChains[0];
                const kurirBlocks = await getKurirBlocks(kurirChain.KodePengiriman);
                const kurirValidation = await validateKurirChain(kurirChain.KodePengiriman);

                result.kurirLeg1Chain = {
                    leg: 1,
                    tipePengiriman: 'FARM_TO_PROCESSOR',
                    identity: {
                        kodeIdentity: kurirChain.KodeIdentity,
                        kodePengiriman: kurirChain.KodePengiriman,
                        namaPerusahaan: kurirChain.NamaPerusahaan,
                        alamat: kurirChain.AlamatPerusahaan,
                        statusChain: kurirChain.StatusChain,
                        totalBlocks: kurirChain.TotalBlocks,
                        genesisHash: kurirChain.GenesisHash,
                        latestBlockHash: kurirChain.LatestBlockHash,
                        upstreamChainHash: kurirChain.UpstreamChainHash,
                        upstreamCycleId: kurirChain.UpstreamCycleId,
                        asalPengirim: kurirChain.AsalPengirim,
                        tujuanPenerima: kurirChain.TujuanPenerima,
                        createdAt: kurirChain.CreatedAt
                    },
                    blocks: kurirBlocks,
                    validation: kurirValidation
                };
            }
        }
    } catch (error) {
        console.error('Unified chain: Kurir Leg 1 error -', error.message);
    }

    // ── SEGMENT 3: Processor chain (cross-DB) ──
    try {
        result.connectionStatus.processor = await testProcessorConnection();
        if (result.connectionStatus.processor) {
            const conn = getProcessorConnection();

            let processorChains = await conn.query(
                `SELECT bi.IdIdentity, bi.KodeIdentity, bi.IdOrder, bi.IdProcessor,
                        bi.KodePeternakan, bi.KodeCycleFarm, bi.FarmLastBlockHash,
                        bi.GenesisHash, bi.LatestBlockHash, bi.TotalBlocks,
                        bi.StatusChain, bi.CreatedAt, bi.CompletedAt,
                        o.KodeOrder, o.NamaPeternakan, o.JenisAyam,
                        pr.NamaProcessor
                 FROM blockchainidentity bi
                 LEFT JOIN orders o ON bi.IdOrder = o.IdOrder
                 LEFT JOIN processor pr ON bi.IdProcessor = pr.IdProcessor
                 WHERE bi.KodeCycleFarm = :kodeCycle
                 ORDER BY bi.CreatedAt ASC
                 LIMIT 5`,
                { type: Sequelize.QueryTypes.SELECT, replacements: { kodeCycle } }
            );

            if (processorChains.length === 0 && result.peternakanChain) {
                processorChains = await conn.query(
                    `SELECT bi.IdIdentity, bi.KodeIdentity, bi.IdOrder, bi.IdProcessor,
                            bi.KodePeternakan, bi.KodeCycleFarm, bi.FarmLastBlockHash,
                            bi.GenesisHash, bi.LatestBlockHash, bi.TotalBlocks,
                            bi.StatusChain, bi.CreatedAt, bi.CompletedAt,
                            o.KodeOrder, o.NamaPeternakan, o.JenisAyam,
                            pr.NamaProcessor
                     FROM blockchainidentity bi
                     LEFT JOIN orders o ON bi.IdOrder = o.IdOrder
                     LEFT JOIN processor pr ON bi.IdProcessor = pr.IdProcessor
                     WHERE o.NamaPeternakan = :namaPeternakan
                     ORDER BY bi.CreatedAt DESC
                     LIMIT 5`,
                    {
                        type: Sequelize.QueryTypes.SELECT,
                        replacements: { namaPeternakan: result.peternakanChain.identity.namaPeternakan }
                    }
                );
            }

            if (processorChains.length > 0) {
                const procChain = processorChains[0];
                const procBlocks = await getProcessorBlocks(procChain.IdIdentity);
                const procValidation = await validateProcessorChain(procChain.IdIdentity);

                result.processorChain = {
                    identity: {
                        idIdentity: procChain.IdIdentity,
                        kodeIdentity: procChain.KodeIdentity,
                        idOrder: procChain.IdOrder,
                        kodeOrder: procChain.KodeOrder,
                        kodeCycleFarm: procChain.KodeCycleFarm,
                        kodePeternakan: procChain.KodePeternakan,
                        farmLastBlockHash: procChain.FarmLastBlockHash,
                        namaPeternakan: procChain.NamaPeternakan,
                        namaProcessor: procChain.NamaProcessor || null,
                        jenisAyam: procChain.JenisAyam,
                        statusChain: procChain.StatusChain,
                        totalBlocks: procChain.TotalBlocks,
                        genesisHash: procChain.GenesisHash,
                        latestBlockHash: procChain.LatestBlockHash,
                        createdAt: procChain.CreatedAt,
                        completedAt: procChain.CompletedAt
                    },
                    blocks: procBlocks,
                    validation: procValidation
                };
            }
        }
    } catch (error) {
        console.error('Unified chain: Processor error -', error.message);
    }

    // ── SEGMENT 4: Kurir Leg 2 — Processor to Retailer (cross-DB) ──
    try {
        if (result.connectionStatus.kurir) {
            const conn = getKurirConnection();

            let kurirLeg2Chains = await conn.query(
                `SELECT bi.*, pk.NamaPerusahaan, pk.AlamatPerusahaan,
                        p.AsalPengirim, p.TujuanPenerima, p.TipePengiriman
                 FROM blockchainidentity bi
                 LEFT JOIN perusahaankurir pk ON bi.KodePerusahaan = pk.KodePerusahaan
                 LEFT JOIN pengiriman p ON bi.KodePengiriman = p.KodePengiriman
                 WHERE bi.UpstreamCycleId = :kodeCycle
                   AND p.TipePengiriman = 'PROCESSOR_TO_RETAILER'
                 ORDER BY bi.CreatedAt ASC
                 LIMIT 3`,
                {
                    type: Sequelize.QueryTypes.SELECT,
                    replacements: { kodeCycle }
                }
            );

            // Fallback: match by Processor's KodePengiriman or KodeOrder or UpstreamChainHash
            if (kurirLeg2Chains.length === 0 && result.processorChain) {
                const kodeOrder = result.processorChain.identity.kodeOrder || '';
                const procLatestHash = result.processorChain.identity.latestBlockHash || '';
                const namaProcessor = result.processorChain.identity.namaProcessor || '';

                let kodePengirimanList = [kodeOrder].filter(Boolean);
                if (result.connectionStatus.processor && result.processorChain.identity.idOrder) {
                    try {
                        const procConn = getProcessorConnection();
                        const procShips = await procConn.query(
                            `SELECT pg.KodePengiriman FROM pengiriman pg
                             JOIN produksi pr ON pg.IdProduksi = pr.IdProduksi
                             WHERE pr.IdOrder = :idOrder`,
                            { type: Sequelize.QueryTypes.SELECT, replacements: { idOrder: result.processorChain.identity.idOrder } }
                        );
                        procShips.forEach(s => { if (s.KodePengiriman) kodePengirimanList.push(s.KodePengiriman); });
                    } catch (e) { /* ignore */ }
                }

                kurirLeg2Chains = await conn.query(
                    `SELECT bi.*, pk.NamaPerusahaan, pk.AlamatPerusahaan,
                            p.AsalPengirim, p.TujuanPenerima, p.TipePengiriman
                     FROM blockchainidentity bi
                     LEFT JOIN perusahaankurir pk ON bi.KodePerusahaan = pk.KodePerusahaan
                     LEFT JOIN pengiriman p ON bi.KodePengiriman = p.KodePengiriman
                     WHERE p.TipePengiriman = 'PROCESSOR_TO_RETAILER'
                       AND (
                           bi.UpstreamChainHash = :procLatestHash
                           ${kodePengirimanList.length > 0 ? 'OR p.ReferensiEksternal IN (:refs)' : ''}
                           ${namaProcessor ? 'OR p.AsalPengirim LIKE :processorLike' : ''}
                       )
                     ORDER BY bi.CreatedAt ASC
                     LIMIT 3`,
                    {
                        type: Sequelize.QueryTypes.SELECT,
                        replacements: {
                            procLatestHash,
                            refs: kodePengirimanList,
                            processorLike: `%${namaProcessor}%`
                        }
                    }
                );
            }

            if (kurirLeg2Chains.length > 0) {
                const leg2Chain = kurirLeg2Chains[0];
                const leg2Blocks = await getKurirBlocks(leg2Chain.KodePengiriman);
                const leg2Validation = await validateKurirChain(leg2Chain.KodePengiriman);

                result.kurirLeg2Chain = {
                    leg: 2,
                    tipePengiriman: 'PROCESSOR_TO_RETAILER',
                    identity: {
                        kodeIdentity: leg2Chain.KodeIdentity,
                        kodePengiriman: leg2Chain.KodePengiriman,
                        namaPerusahaan: leg2Chain.NamaPerusahaan,
                        alamat: leg2Chain.AlamatPerusahaan,
                        statusChain: leg2Chain.StatusChain,
                        totalBlocks: leg2Chain.TotalBlocks,
                        genesisHash: leg2Chain.GenesisHash,
                        latestBlockHash: leg2Chain.LatestBlockHash,
                        upstreamChainHash: leg2Chain.UpstreamChainHash,
                        upstreamCycleId: leg2Chain.UpstreamCycleId,
                        asalPengirim: leg2Chain.AsalPengirim,
                        tujuanPenerima: leg2Chain.TujuanPenerima,
                        createdAt: leg2Chain.CreatedAt
                    },
                    blocks: leg2Blocks,
                    validation: leg2Validation
                };
            }
        }
    } catch (error) {
        console.error('Unified chain: Kurir Leg 2 error -', error.message);
    }

    // ── SEGMENT 5: Retailer chain (cross-DB, lookup by Kurir Leg 2 pengiriman) ──
    try {
        result.connectionStatus.retailer = await testRetailerConnection();
        if (result.connectionStatus.retailer) {
            const conn = getRetailerConnection();
            let retailerChains = [];

            if (result.kurirLeg2Chain && result.kurirLeg2Chain.identity.kodePengiriman) {
                retailerChains = await conn.query(
                    `SELECT bi.IdIdentity, bi.KodeIdentity, bi.IdOrder, bi.IdRetailer,
                            bi.KodeProcessor, bi.KodePengirimanKurir, bi.KurirLastBlockHash,
                            bi.GenesisHash, bi.LatestBlockHash, bi.TotalBlocks,
                            bi.StatusChain, bi.CreatedAt, bi.CompletedAt,
                            o.KodeOrder, o.NamaProcessor, o.NamaProduk,
                            r.NamaRetailer, r.AlamatRetailer
                     FROM blockchainidentity bi
                     LEFT JOIN orders o ON bi.IdOrder = o.IdOrder
                     LEFT JOIN retailer r ON bi.IdRetailer = r.IdRetailer
                     WHERE bi.KodePengirimanKurir = :kodePengirimanKurir
                     ORDER BY bi.CreatedAt ASC
                     LIMIT 5`,
                    { type: Sequelize.QueryTypes.SELECT, replacements: { kodePengirimanKurir: result.kurirLeg2Chain.identity.kodePengiriman } }
                );
            }

            if (retailerChains.length === 0 && result.processorChain) {
                const processorName = result.processorChain.identity.namaProcessor || result.processorChain.identity.namaPeternakan;
                if (processorName) {
                    retailerChains = await conn.query(
                        `SELECT bi.IdIdentity, bi.KodeIdentity, bi.IdOrder, bi.IdRetailer,
                                bi.KodeProcessor, bi.KodePengirimanKurir, bi.KurirLastBlockHash,
                                bi.GenesisHash, bi.LatestBlockHash, bi.TotalBlocks,
                                bi.StatusChain, bi.CreatedAt, bi.CompletedAt,
                                o.KodeOrder, o.NamaProcessor, o.NamaProduk,
                                r.NamaRetailer, r.AlamatRetailer
                         FROM blockchainidentity bi
                         LEFT JOIN orders o ON bi.IdOrder = o.IdOrder
                         LEFT JOIN retailer r ON bi.IdRetailer = r.IdRetailer
                         WHERE o.NamaProcessor LIKE :processorLike
                         ORDER BY bi.CreatedAt DESC
                         LIMIT 5`,
                        {
                            type: Sequelize.QueryTypes.SELECT,
                            replacements: { processorLike: `%${processorName}%` }
                        }
                    );
                }
            }

            if (retailerChains.length === 0 && result.kurirLeg2Chain) {
                const tujuan = result.kurirLeg2Chain.identity.tujuanPenerima;
                if (tujuan) {
                    retailerChains = await conn.query(
                        `SELECT bi.IdIdentity, bi.KodeIdentity, bi.IdOrder, bi.IdRetailer,
                                bi.KodeProcessor, bi.KodePengirimanKurir, bi.KurirLastBlockHash,
                                bi.GenesisHash, bi.LatestBlockHash, bi.TotalBlocks,
                                bi.StatusChain, bi.CreatedAt, bi.CompletedAt,
                                o.KodeOrder, o.NamaProcessor, o.NamaProduk,
                                r.NamaRetailer, r.AlamatRetailer
                         FROM blockchainidentity bi
                         LEFT JOIN orders o ON bi.IdOrder = o.IdOrder
                         LEFT JOIN retailer r ON bi.IdRetailer = r.IdRetailer
                         WHERE r.NamaRetailer LIKE :retailerLike
                         ORDER BY bi.CreatedAt DESC
                         LIMIT 5`,
                        {
                            type: Sequelize.QueryTypes.SELECT,
                            replacements: { retailerLike: `%${tujuan}%` }
                        }
                    );
                }
            }

            if (retailerChains.length > 0) {
                const retChain = retailerChains[0];
                const retBlocks = await getRetailerBlocks(retChain.IdIdentity);
                const retValidation = await validateRetailerChain(retChain.IdIdentity);

                result.retailerChain = {
                    identity: {
                        idIdentity: retChain.IdIdentity,
                        kodeIdentity: retChain.KodeIdentity,
                        kodeOrder: retChain.KodeOrder,
                        namaProcessor: retChain.NamaProcessor,
                        namaProduk: retChain.NamaProduk,
                        namaRetailer: retChain.NamaRetailer,
                        alamatRetailer: retChain.AlamatRetailer,
                        kodePengirimanKurir: retChain.KodePengirimanKurir,
                        kurirLastBlockHash: retChain.KurirLastBlockHash,
                        statusChain: retChain.StatusChain,
                        totalBlocks: retChain.TotalBlocks,
                        genesisHash: retChain.GenesisHash,
                        latestBlockHash: retChain.LatestBlockHash,
                        createdAt: retChain.CreatedAt,
                        completedAt: retChain.CompletedAt
                    },
                    blocks: retBlocks,
                    validation: retValidation
                };
            }
        }
    } catch (error) {
        console.error('Unified chain: Retailer error -', error.message);
    }

    // ── BUILD UNIFIED TIMELINE ──
    let unifiedIndex = 0;

    if (result.peternakanChain) {
        result.peternakanChain.blocks.forEach(b => {
            result.unifiedTimeline.push({
                node: 'NODE_PETERNAKAN',
                nodeLabel: '🏗️ Peternakan',
                nodeColor: '#10b981',
                segment: 1,
                segmentLabel: 'Peternakan',
                ...b,
                timestamp: b.CreatedAt,
                unifiedIndex: unifiedIndex++
            });
        });
    }

    if (result.kurirLeg1Chain) {
        result.kurirLeg1Chain.blocks.forEach(b => {
            result.unifiedTimeline.push({
                node: 'NODE_KURIR',
                nodeLabel: '🚛 Kurir (Farm → Processor)',
                nodeColor: '#f59e0b',
                segment: 2,
                segmentLabel: 'Pengiriman ke Processor',
                kurirLeg: 1,
                ...b,
                timestamp: b.CreatedAt,
                unifiedIndex: unifiedIndex++
            });
        });
    }

    if (result.processorChain) {
        result.processorChain.blocks.forEach(b => {
            result.unifiedTimeline.push({
                node: 'NODE_PROCESSOR',
                nodeLabel: '🏭 Processor',
                nodeColor: '#8b5cf6',
                segment: 3,
                segmentLabel: 'Processing',
                ...b,
                timestamp: b.CreatedAt,
                unifiedIndex: unifiedIndex++
            });
        });
    }

    if (result.kurirLeg2Chain) {
        result.kurirLeg2Chain.blocks.forEach(b => {
            result.unifiedTimeline.push({
                node: 'NODE_KURIR',
                nodeLabel: '🚛 Kurir (Processor → Retailer)',
                nodeColor: '#f59e0b',
                segment: 4,
                segmentLabel: 'Pengiriman ke Retailer',
                kurirLeg: 2,
                ...b,
                timestamp: b.CreatedAt,
                unifiedIndex: unifiedIndex++
            });
        });
    }

    if (result.retailerChain) {
        result.retailerChain.blocks.forEach(b => {
            result.unifiedTimeline.push({
                node: 'NODE_RETAILER',
                nodeLabel: '🏪 Retailer',
                nodeColor: '#ec4899',
                segment: 5,
                segmentLabel: 'Retailer',
                ...b,
                timestamp: b.CreatedAt,
                unifiedIndex: unifiedIndex++
            });
        });
    }

    // ── BUILD SUPPLY CHAIN NODES (5 segments) ──
    if (result.peternakanChain) {
        result.supplyChainNodes.push({
            node: 'NODE_PETERNAKAN',
            label: 'Peternakan',
            icon: '🏗️',
            color: '#10b981',
            segment: 1,
            status: result.peternakanChain.identity.statusChain,
            totalBlocks: result.peternakanChain.blocks.length,
            identity: result.peternakanChain.identity.kodeIdentity,
            name: result.peternakanChain.identity.namaPeternakan,
            connected: true
        });
    } else {
        result.supplyChainNodes.push({
            node: 'NODE_PETERNAKAN', label: 'Peternakan', icon: '🏗️',
            color: '#10b981', segment: 1, status: 'NOT_LINKED',
            totalBlocks: 0, connected: true
        });
    }

    if (result.kurirLeg1Chain) {
        result.supplyChainNodes.push({
            node: 'NODE_KURIR',
            label: 'Kurir (Leg 1)',
            sublabel: 'Farm → Processor',
            icon: '🚛',
            color: '#f59e0b',
            segment: 2,
            kurirLeg: 1,
            status: result.kurirLeg1Chain.identity.statusChain,
            totalBlocks: result.kurirLeg1Chain.blocks.length,
            identity: result.kurirLeg1Chain.identity.kodeIdentity,
            name: result.kurirLeg1Chain.identity.namaPerusahaan,
            route: `${result.kurirLeg1Chain.identity.asalPengirim || '?'} → ${result.kurirLeg1Chain.identity.tujuanPenerima || '?'}`,
            connected: true
        });
    } else {
        result.supplyChainNodes.push({
            node: 'NODE_KURIR', label: 'Kurir (Leg 1)', sublabel: 'Farm → Processor',
            icon: '🚛', color: '#f59e0b', segment: 2, kurirLeg: 1,
            status: 'NOT_LINKED', totalBlocks: 0, connected: result.connectionStatus.kurir
        });
    }

    if (result.processorChain) {
        result.supplyChainNodes.push({
            node: 'NODE_PROCESSOR',
            label: 'Processor',
            icon: '🏭',
            color: '#8b5cf6',
            segment: 3,
            status: result.processorChain.identity.statusChain,
            totalBlocks: result.processorChain.blocks.length,
            identity: result.processorChain.identity.kodeIdentity,
            name: result.processorChain.identity.kodeOrder || result.processorChain.identity.namaPeternakan,
            connected: true
        });
    } else {
        result.supplyChainNodes.push({
            node: 'NODE_PROCESSOR', label: 'Processor', icon: '🏭',
            color: '#8b5cf6', segment: 3, status: 'NOT_LINKED',
            totalBlocks: 0, connected: result.connectionStatus.processor
        });
    }

    if (result.kurirLeg2Chain) {
        result.supplyChainNodes.push({
            node: 'NODE_KURIR',
            label: 'Kurir (Leg 2)',
            sublabel: 'Processor → Retailer',
            icon: '🚛',
            color: '#f59e0b',
            segment: 4,
            kurirLeg: 2,
            status: result.kurirLeg2Chain.identity.statusChain,
            totalBlocks: result.kurirLeg2Chain.blocks.length,
            identity: result.kurirLeg2Chain.identity.kodeIdentity,
            name: result.kurirLeg2Chain.identity.namaPerusahaan,
            route: `${result.kurirLeg2Chain.identity.asalPengirim || '?'} → ${result.kurirLeg2Chain.identity.tujuanPenerima || '?'}`,
            connected: true
        });
    } else {
        result.supplyChainNodes.push({
            node: 'NODE_KURIR', label: 'Kurir (Leg 2)', sublabel: 'Processor → Retailer',
            icon: '🚛', color: '#f59e0b', segment: 4, kurirLeg: 2,
            status: 'NOT_LINKED', totalBlocks: 0, connected: result.connectionStatus.kurir
        });
    }

    if (result.retailerChain) {
        result.supplyChainNodes.push({
            node: 'NODE_RETAILER',
            label: 'Retailer',
            icon: '🏪',
            color: '#ec4899',
            segment: 5,
            status: result.retailerChain.identity.statusChain,
            totalBlocks: result.retailerChain.blocks.length,
            identity: result.retailerChain.identity.kodeIdentity,
            name: result.retailerChain.identity.namaRetailer || result.retailerChain.identity.namaProcessor,
            connected: true
        });
    } else {
        const retailerInfo = result.kurirLeg2Chain?.identity?.tujuanPenerima;
        const leg2Completed = result.kurirLeg2Chain?.identity?.statusChain === 'COMPLETED';
        result.supplyChainNodes.push({
            node: 'NODE_RETAILER',
            label: 'Retailer',
            icon: '🏪',
            color: '#ec4899',
            segment: 5,
            status: leg2Completed ? 'RECEIVED' : (result.kurirLeg2Chain ? 'WAITING' : 'NOT_LINKED'),
            totalBlocks: 0,
            name: retailerInfo || null,
            connected: result.connectionStatus.retailer
        });
    }

    return result;
}

// ============================================================================
// UNIFIED CROSS-CHAIN VALIDATION
// ============================================================================

async function validateUnifiedChainByCycle(sequelizePeternakan, kodeCycle) {
    const report = {
        valid: true,
        segments: [],
        transitions: [],
        summary: ''
    };

    const chain = await getUnifiedChainByCycle(sequelizePeternakan, kodeCycle);

    const segDefs = [
        { key: 'peternakanChain',  label: '1. Peternakan',  validate: () => blockchainHelper.validateChain(sequelizePeternakan, kodeCycle) },
        { key: 'kurirLeg1Chain',   label: '2. Kurir Leg 1', validate: () => chain.kurirLeg1Chain?.validation },
        { key: 'processorChain',   label: '3. Processor',   validate: () => chain.processorChain?.validation },
        { key: 'kurirLeg2Chain',   label: '4. Kurir Leg 2', validate: () => chain.kurirLeg2Chain?.validation },
        { key: 'retailerChain',    label: '5. Retailer',    validate: () => chain.retailerChain?.validation }
    ];

    for (const seg of segDefs) {
        const segChain = chain[seg.key];
        if (!segChain) {
            report.segments.push({
                label: seg.label,
                found: false,
                valid: null,
                message: `${seg.label} chain not found or not linked yet`
            });
            continue;
        }
        const validation = await seg.validate();
        report.segments.push({
            label: seg.label,
            found: true,
            valid: validation ? validation.valid : true,
            totalBlocks: segChain.blocks ? segChain.blocks.length : (segChain.identity?.totalBlocks || 0),
            message: validation ? validation.message : 'OK',
            upstreamLinked: validation?.upstreamLinked
        });
        if (validation && !validation.valid) report.valid = false;
    }

    function hashExistsInChain(blocks, hash) {
        if (!hash || !blocks || !blocks.length) return false;
        return blocks.some(b => b.CurrentHash === hash);
    }

    function blockTypeForHash(blocks, hash) {
        if (!hash || !blocks) return null;
        const b = blocks.find(b => b.CurrentHash === hash);
        return b ? b.TipeBlock : null;
    }

    let petBlocks = [];
    try {
        petBlocks = await sequelizePeternakan.query(
            `SELECT BlockIndex, TipeBlock, CurrentHash FROM ledger_peternakan
             WHERE KodeCycle = :kodeCycle ORDER BY BlockIndex ASC`,
            { type: sequelizePeternakan.QueryTypes.SELECT, replacements: { kodeCycle } }
        );
    } catch (e) { /* non-fatal */ }

    const procBlocks = chain.processorChain?.blocks || [];
    const kurirLeg1Blocks = chain.kurirLeg1Chain?.blocks || [];
    const kurirLeg2Blocks = chain.kurirLeg2Chain?.blocks || [];

    const transitions = [
        {
            from: 'Peternakan',
            to: 'Kurir Leg 1',
            fromHash: chain.kurirLeg1Chain?.identity?.upstreamChainHash,
            upstreamBlocks: petBlocks,
            toExpectedPrev: chain.kurirLeg1Chain?.identity?.upstreamChainHash
        },
        {
            from: 'Kurir Leg 1',
            to: 'Processor',
            fromHash: chain.kurirLeg1Chain?.identity?.latestBlockHash,
            upstreamBlocks: [...kurirLeg1Blocks, ...petBlocks],
            toExpectedPrev: chain.processorChain?.identity?.farmLastBlockHash
        },
        {
            from: 'Processor',
            to: 'Kurir Leg 2',
            fromHash: chain.kurirLeg2Chain?.identity?.upstreamChainHash,
            upstreamBlocks: procBlocks,
            toExpectedPrev: chain.kurirLeg2Chain?.identity?.upstreamChainHash
        },
        {
            from: 'Kurir Leg 2',
            to: 'Retailer',
            fromHash: chain.kurirLeg2Chain?.identity?.latestBlockHash,
            upstreamBlocks: [...kurirLeg2Blocks, ...procBlocks],
            toExpectedPrev: chain.retailerChain?.validation?.upstreamHash
        }
    ];

    for (const trans of transitions) {
        if (!trans.fromHash || !trans.toExpectedPrev) {
            report.transitions.push({
                from: trans.from,
                to: trans.to,
                valid: null,
                message: `Cannot verify: one or both segments missing`
            });
            continue;
        }

        let linked;
        let linkMessage;
        if (trans.fromHash === trans.toExpectedPrev) {
            linked = true;
            const blockType = (trans.upstreamBlocks && blockTypeForHash(trans.upstreamBlocks, trans.toExpectedPrev)) || null;
            linkMessage = blockType
                ? `✓ ${trans.from} → ${trans.to} linked at ${blockType} block`
                : `✓ ${trans.from} → ${trans.to} hash link intact`;
        } else if (trans.upstreamBlocks && trans.upstreamBlocks.length > 0) {
            linked = hashExistsInChain(trans.upstreamBlocks, trans.toExpectedPrev);
            const blockType = blockTypeForHash(trans.upstreamBlocks, trans.toExpectedPrev) || '?';
            if (linked) {
                const isProperHandoff = blockType === 'TRANSFER_PROCESSOR' || blockType === 'TRANSFERRED' || blockType === 'TRANSFER_TO_RETAIL' || blockType === 'DELIVERY' || blockType === 'NOTA_PENERIMAAN';
                linkMessage = isProperHandoff
                    ? `✓ ${trans.from} → ${trans.to} linked at ${blockType} block`
                    : `⚠ ${trans.from} → ${trans.to} linked at ${blockType}`;
            } else {
                linked = false;
                linkMessage = `✗ ${trans.from} → ${trans.to}: upstream hash not found in ${trans.from} chain`;
            }
        } else {
            linked = trans.fromHash === trans.toExpectedPrev;
            linkMessage = linked
                ? `✓ ${trans.from} → ${trans.to} hash link intact`
                : `✗ Hash mismatch: ${trans.from}.latestHash ≠ ${trans.to}.genesisParent`;
        }

        if (!linked) report.valid = false;
        report.transitions.push({
            from: trans.from,
            to: trans.to,
            valid: linked,
            fromHash: trans.fromHash.substring(0, 12) + '...',
            toExpectedPrev: trans.toExpectedPrev.substring(0, 12) + '...',
            message: linkMessage
        });
    }

    const segmentsFound = report.segments.filter(s => s.found).length;
    report.summary = report.valid
        ? `✓ Unified chain valid (${segmentsFound}/5 segments linked)`
        : `✗ Chain integrity broken — check transition details`;
    report.totalBlocks = report.segments.reduce((sum, s) => sum + (s.totalBlocks || 0), 0);

    return report;
}

async function getAllUnifiedChains(sequelizePeternakan) {
    let peternakanChains;
    try {
        peternakanChains = await sequelizePeternakan.query(
            `SELECT bi.KodeCycle, bi.KodeIdentity, bi.KodePeternakan,
                    bi.StatusChain, bi.TotalBlocks, bi.GenesisHash, bi.LatestBlockHash,
                    bi.CreatedAt, bi.CompletedAt,
                    p.NamaPeternakan, p.LokasiPeternakan
             FROM blockchainidentity bi
             JOIN peternakan p ON bi.KodePeternakan = p.KodePeternakan
             ORDER BY bi.CreatedAt DESC`,
            { type: sequelizePeternakan.QueryTypes.SELECT }
        );
    } catch (err) {
        console.error('getAllUnifiedChains: failed to load Peternakan chains -', err.message);
        return [];
    }

    const settled = await Promise.allSettled(
        peternakanChains.map(async (farmChain) => {
            const unified = await getUnifiedChainByCycle(sequelizePeternakan, farmChain.KodeCycle);

            const segmentStatus = {
                peternakan: unified.peternakanChain?.identity?.statusChain || null,
                kurir1:     unified.kurirLeg1Chain?.identity?.statusChain   || null,
                processor:  unified.processorChain?.identity?.statusChain   || null,
                kurir2:     unified.kurirLeg2Chain?.identity?.statusChain   || null,
                retailer:   unified.retailerChain?.identity?.statusChain    || null,
            };

            const segmentBlocks = {
                peternakan: unified.peternakanChain?.blocks?.length || 0,
                kurir1:     unified.kurirLeg1Chain?.blocks?.length  || 0,
                processor:  unified.processorChain?.blocks?.length  || 0,
                kurir2:     unified.kurirLeg2Chain?.blocks?.length  || 0,
                retailer:   unified.retailerChain?.blocks?.length   || 0,
            };

            const segmentCount = Object.values(segmentStatus).filter(s => s !== null).length;
            const totalBlocks  = Object.values(segmentBlocks).reduce((a, b) => a + b, 0);

            let overallStatus;
            if (segmentCount >= 5) {
                overallStatus = 'COMPLETE';
            } else if (segmentCount > 1) {
                overallStatus = 'IN_PROGRESS';
            } else {
                overallStatus = 'FARM_ONLY';
            }

            return {
                cycleId:         farmChain.KodeCycle,
                kodeIdentity:    farmChain.KodeIdentity,
                kodePeternakan:  farmChain.KodePeternakan,
                namaPeternakan:  farmChain.NamaPeternakan,
                lokasiPeternakan: farmChain.LokasiPeternakan || null,
                farmStatus:      farmChain.StatusChain,
                genesisHash:     farmChain.GenesisHash,
                latestBlockHash: farmChain.LatestBlockHash,
                createdAt:       farmChain.CreatedAt,
                completedAt:     farmChain.CompletedAt || null,
                totalBlocks,
                totalSegments:   segmentCount,
                segmentStatus,
                segmentBlocks,
                overallStatus,
                connectionStatus: unified.connectionStatus,
                supplyChainNodes: unified.supplyChainNodes,
                unifiedTimeline:  unified.unifiedTimeline,
            };
        })
    );

    return settled
        .filter(r => r.status === 'fulfilled' && r.value !== null)
        .map(r => r.value);
}

module.exports = {
    getKurirConnection,
    getProcessorConnection,
    getRetailerConnection,
    testKurirConnection,
    testProcessorConnection,
    testRetailerConnection,
    testAllConnections,
    getAllKurirChains,
    getKurirBlocks,
    validateKurirChain,
    getAllProcessorChains,
    getProcessorBlocks,
    validateProcessorChain,
    getAllRetailerChains,
    getRetailerBlocks,
    validateRetailerChain,
    getUnifiedChainByCycle,
    getAllUnifiedChains,
    validateUnifiedChainByCycle
};
