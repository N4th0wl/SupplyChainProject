// ============================================================================
// BLOCKCHAIN HELPER - Node Peternakan (Hybrid Off-Chain + EVM On-Chain)
// ============================================================================

const crypto = require('crypto');
const path = require('path');
const { Sequelize } = require('sequelize');

let web3Client = null;
try {
    web3Client = require(path.resolve(__dirname, '../../../blockchain/client/web3Client'));
} catch (e) {
    web3Client = null;
}

const GENESIS_PREV_HASH = '0000000000000000000000000000000000000000000000000000000000000000';
const MORTALITY_THRESHOLD = 10.0; // % batas wajar kematian untuk status panen

function canonicalStringify(obj) {
    if (obj === null || typeof obj !== 'object') {
        return JSON.stringify(obj);
    }
    if (typeof obj.toJSON === 'function') {
        return canonicalStringify(obj.toJSON());
    }
    if (Array.isArray(obj)) {
        return '[' + obj.map((item) => (
            item === undefined || typeof item === 'function' || typeof item === 'symbol'
                ? 'null'
                : canonicalStringify(item)
        )).join(',') + ']';
    }
    const keys = Object.keys(obj)
        .filter((k) => k !== '_meta' && obj[k] !== undefined && typeof obj[k] !== 'function' && typeof obj[k] !== 'symbol')
        .sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalStringify(obj[k])).join(',') + '}';
}

function computePayloadHash(dataPayload) {
    const obj = typeof dataPayload === 'string' ? JSON.parse(dataPayload) : (dataPayload || {});
    return crypto.createHash('sha256').update(canonicalStringify(obj)).digest('hex');
}

/**
 * Generate SHA-256 hash from block components
 */
function generateHash(blockIndex, previousHash, tipeBlock, dataPayload, timestamp, nonce = 0) {
    const payloadStr = typeof dataPayload === 'string' ? dataPayload : canonicalStringify(dataPayload);
    const input = `${blockIndex}|${previousHash}|${tipeBlock}|${payloadStr}|${timestamp}|${nonce}`;
    return crypto.createHash('sha256').update(input).digest('hex');
}

/**
 * Generate KodeBlock & KodeIdentity
 */
function generateKodeIdentity(kodeCycle) {
    return `CHAIN-${String(kodeCycle).padStart(6, '0')}`;
}

function generateKodeBlock(kodeCycle, blockIndex) {
    return `BLK-${kodeCycle}-${String(blockIndex).padStart(4, '0')}`;
}

/**
 * Get the previous hash and next block index for a cycle
 */
async function getLastBlockInfo(sequelize, kodeCycle, transaction = null) {
    const opts = { type: Sequelize.QueryTypes.SELECT };
    if (transaction) opts.transaction = transaction;

    const lockClause = transaction ? ' FOR UPDATE' : '';
    const [lastBlock] = await sequelize.query(
        `SELECT BlockIndex, CurrentHash FROM ledger_peternakan WHERE KodeCycle = :kodeCycle ORDER BY BlockIndex DESC LIMIT 1${lockClause}`,
        { ...opts, replacements: { kodeCycle } }
    );

    if (lastBlock) {
        return {
            previousHash: lastBlock.CurrentHash,
            nextIndex: lastBlock.BlockIndex + 1
        };
    }

    return {
        previousHash: GENESIS_PREV_HASH,
        nextIndex: 0
    };
}

/**
 * Calculate cumulative mortality rate (%) for a kandang
 * Returns { totalMati, totalReject, initialPop, mortalityRate }
 */
async function calcMortalityRate(sequelize, kodeKandang, transaction = null) {
    const opts = { type: Sequelize.QueryTypes.SELECT };
    if (transaction) opts.transaction = transaction;

    // Total deaths & rejects recorded for this kandang
    const [mortData] = await sequelize.query(
        `SELECT COALESCE(SUM(JumlahMati), 0) AS totalMati, COALESCE(SUM(JumlahReject), 0) AS totalReject FROM statuskematian WHERE KodeKandang = :kodeKandang`,
        { ...opts, replacements: { kodeKandang } }
    );

    // Initial population from DOC placed in this kandang
    const [docData] = await sequelize.query(
        `SELECT COALESCE(SUM(JumlahDiterima - COALESCE(JumlahMatiPraKandang, 0)), 0) AS initPop FROM doc WHERE KodeKandang = :kodeKandang`,
        { ...opts, replacements: { kodeKandang } }
    );

    const totalMati = parseInt(mortData.totalMati) || 0;
    const totalReject = parseInt(mortData.totalReject) || 0;
    let initialPop = parseInt(docData.initPop) || 0;

    // Fallback to earliest StatusKandang population if DOC row was split or not found
    if (initialPop <= 0) {
        const [earliestStatus] = await sequelize.query(
            `SELECT Populasi FROM statuskandang WHERE KodeKandang = :kodeKandang ORDER BY TanggalPemeriksaan ASC, KodeStatus ASC LIMIT 1`,
            { ...opts, replacements: { kodeKandang } }
        );
        if (earliestStatus && earliestStatus.Populasi > 0) {
            initialPop = parseInt(earliestStatus.Populasi) || 0;
        }
    }

    const mortalityRate = initialPop > 0 ? parseFloat(((totalMati / initialPop) * 100).toFixed(2)) : 0;

    return { totalMati, totalReject, initialPop, mortalityRate };
}

async function anchorAndPersistEvm(sequelize, params) {
    if (!web3Client) return { onChain: false };
    try {
        const evmAnchor = await web3Client.anchorBlockToEVM(params);
        if (evmAnchor && evmAnchor.onChain) {
            await sequelize.query(
                `UPDATE ledger_peternakan
                 SET EvmTxHash = :txHash, EvmBlockNumber = :blockNumber, EvmNetwork = :network,
                     EvmContractAddress = :contractAddress, EvmStatus = 'ANCHORED', AnchoredAt = NOW()
                 WHERE KodeBlock = :kodeBlock`,
                {
                    replacements: {
                        txHash: evmAnchor.txHash,
                        blockNumber: evmAnchor.blockNumber || null,
                        network: evmAnchor.network || null,
                        contractAddress: evmAnchor.contractAddress || null,
                        kodeBlock: params.kodeBlock
                    }
                }
            );
        } else {
            await sequelize.query(
                `UPDATE ledger_peternakan SET EvmStatus = 'OFFCHAIN_FALLBACK' WHERE KodeBlock = :kodeBlock`,
                { replacements: { kodeBlock: params.kodeBlock } }
            );
        }
        return evmAnchor;
    } catch (_) {
        return { onChain: false };
    }
}

/**
 * Core function: Create a new block in ledger_peternakan + anchor on EVM Smart Contract
 */
async function createBlock(sequelize, { kodePeternakan, kodeCycle, kodeKandang = null, tipeBlock, dataPayload, statusChain = 'ACTIVE', transaction = null }) {
    const { previousHash, nextIndex } = await getLastBlockInfo(sequelize, kodeCycle, transaction);

    const timestamp = new Date().toISOString();
    const nonce = 0;
    const payloadHash = computePayloadHash(dataPayload);
    const currentHash = generateHash(nextIndex, previousHash, tipeBlock, dataPayload, timestamp, nonce);
    const kodeBlock = generateKodeBlock(kodeCycle, nextIndex);
    const kodeIdentity = generateKodeIdentity(kodeCycle);

    const enrichedPayload = {
        ...dataPayload,
        _meta: {
            payloadHash,
            timestamp,
            nonce
        }
    };

    const queryOpts = {};
    if (transaction) queryOpts.transaction = transaction;

    // Insert block into ledger_peternakan
    await sequelize.query(
        `INSERT INTO ledger_peternakan 
         (KodeBlock, KodePeternakan, KodeCycle, KodeKandang, TipeBlock, BlockIndex, PreviousHash, CurrentHash, DataPayload, PayloadHash, Nonce, EvmStatus, StatusBlock, CreatedAt, ValidatedAt) 
         VALUES (:kodeBlock, :kodePeternakan, :kodeCycle, :kodeKandang, :tipeBlock, :blockIndex, :previousHash, :currentHash, :dataPayload, :payloadHash, :nonce, 'PENDING', 'VALIDATED', NOW(), NOW())`,
        {
            ...queryOpts,
            replacements: {
                kodeBlock,
                kodePeternakan,
                kodeCycle,
                kodeKandang,
                tipeBlock,
                blockIndex: nextIndex,
                previousHash,
                currentHash,
                dataPayload: JSON.stringify(enrichedPayload),
                payloadHash,
                nonce
            }
        }
    );

    // Update BlockchainIdentity
    await sequelize.query(
        `UPDATE blockchainidentity 
         SET LatestBlockHash = :currentHash, TotalBlocks = (SELECT COUNT(*) FROM ledger_peternakan WHERE KodeCycle = :kodeCycle) 
         WHERE KodeCycle = :kodeCycle`,
        {
            ...queryOpts,
            replacements: { currentHash, kodeCycle }
        }
    );

    const evmParams = {
        chainId: kodeIdentity,
        kodeBlock,
        blockIndex: nextIndex,
        tipeBlock,
        previousHash,
        currentHash,
        dataPayload: enrichedPayload,
        upstreamChainId: '',
        upstreamChainHash: '',
        nodeType: 'NODE_PETERNAKAN',
        statusChain
    };

    let evmAnchor = { onChain: false, pendingAfterCommit: Boolean(transaction) };
    if (web3Client) {
        if (transaction && typeof transaction.afterCommit === 'function') {
            transaction.afterCommit(() => {
                anchorAndPersistEvm(sequelize, evmParams).catch(() => {});
            });
        } else {
            evmAnchor = await anchorAndPersistEvm(sequelize, evmParams);
        }
    }

    return { kodeBlock, blockIndex: nextIndex, previousHash, currentHash, tipeBlock, evmAnchor };
}

// ============================================================================
// HIGH-LEVEL BLOCK CREATORS (Called from route handlers)
// ============================================================================

/**
 * 1. GENESIS Block - Created when a new Cycle starts
 */
async function createGenesisBlock(sequelize, { kodePeternakan, kodeCycle, tanggalMulai, durasiCycle, sisaHariPanen, transaction = null }) {
    const timestamp = new Date().toISOString();
    const kodeIdentity = generateKodeIdentity(kodeCycle);
    const kodeBlock = generateKodeBlock(kodeCycle, 0);

    const dataPayload = {
        event: 'GENESIS',
        node: 'NODE_PETERNAKAN',
        cycle_id: kodeCycle,
        tanggal_mulai: tanggalMulai,
        durasi_cycle: durasiCycle,
        sisa_hari_panen: sisaHariPanen
    };

    const payloadHash = computePayloadHash(dataPayload);
    const genesisHash = generateHash(0, GENESIS_PREV_HASH, 'GENESIS', dataPayload, timestamp, 0);
    const enrichedPayload = {
        ...dataPayload,
        _meta: {
            payloadHash,
            timestamp,
            nonce: 0
        }
    };

    const queryOpts = {};
    if (transaction) queryOpts.transaction = transaction;

    // Create BlockchainIdentity
    await sequelize.query(
        `INSERT INTO blockchainidentity 
         (KodeIdentity, KodePeternakan, KodeCycle, GenesisHash, LatestBlockHash, TotalBlocks, StatusChain, CreatedAt) 
         VALUES (:kodeIdentity, :kodePeternakan, :kodeCycle, :genesisHash, :genesisHash, 1, 'ACTIVE', NOW())`,
        {
            ...queryOpts,
            replacements: { kodeIdentity, kodePeternakan, kodeCycle, genesisHash }
        }
    );

    // Insert Genesis Block
    await sequelize.query(
        `INSERT INTO ledger_peternakan 
         (KodeBlock, KodePeternakan, KodeCycle, KodeKandang, TipeBlock, BlockIndex, PreviousHash, CurrentHash, DataPayload, PayloadHash, Nonce, EvmStatus, StatusBlock, CreatedAt, ValidatedAt) 
         VALUES (:kodeBlock, :kodePeternakan, :kodeCycle, NULL, 'GENESIS', 0, :previousHash, :currentHash, :dataPayload, :payloadHash, 0, 'PENDING', 'VALIDATED', NOW(), NOW())`,
        {
            ...queryOpts,
            replacements: {
                kodeBlock,
                kodePeternakan,
                kodeCycle,
                previousHash: GENESIS_PREV_HASH,
                currentHash: genesisHash,
                dataPayload: JSON.stringify(enrichedPayload),
                payloadHash
            }
        }
    );

    const evmParams = {
        chainId: kodeIdentity,
        kodeBlock,
        blockIndex: 0,
        tipeBlock: 'GENESIS',
        previousHash: GENESIS_PREV_HASH,
        currentHash: genesisHash,
        dataPayload: enrichedPayload,
        upstreamChainId: '',
        upstreamChainHash: '',
        nodeType: 'NODE_PETERNAKAN',
        statusChain: 'ACTIVE'
    };

    let evmAnchor = { onChain: false, pendingAfterCommit: Boolean(transaction) };
    if (web3Client) {
        if (transaction && typeof transaction.afterCommit === 'function') {
            transaction.afterCommit(() => {
                anchorAndPersistEvm(sequelize, evmParams).catch(() => {});
            });
        } else {
            evmAnchor = await anchorAndPersistEvm(sequelize, evmParams);
        }
    }

    return { kodeIdentity, kodeBlock, genesisHash, evmAnchor };
}

/**
 * 2. KANDANG_AKTIF Block - Created when a Kandang is set up
 */
async function createKandangAktifBlock(sequelize, { kodePeternakan, kodeCycle, kodeKandang, kodeTim, panjang, lebar, lantai, kepadatan, suhu, transaction = null }) {
    return await createBlock(sequelize, {
        kodePeternakan,
        kodeCycle,
        kodeKandang,
        tipeBlock: 'KANDANG_AKTIF',
        dataPayload: {
            event: 'KANDANG_AKTIF',
            node: 'NODE_PETERNAKAN',
            kode_kandang: kodeKandang,
            kode_tim: kodeTim,
            panjang: panjang,
            lebar: lebar,
            lantai: lantai,
            kepadatan: kepadatan,
            suhu: suhu
        },
        transaction
    });
}

/**
 * 3. DOC_MASUK Block - Created when DOC is placed into a Kandang
 */
async function createDocMasukBlock(sequelize, { kodePeternakan, kodeCycle, kodeKandang, kodeDOC, brandDOC, tipeAyam, tanggalMasuk, jumlahDipesan, jumlahDiterima, jumlahMatiPraKandang, jumlahDitempatkan, kondisiAwal, transaction = null }) {
    return await createBlock(sequelize, {
        kodePeternakan,
        kodeCycle,
        kodeKandang,
        tipeBlock: 'DOC_MASUK',
        dataPayload: {
            event: 'DOC_MASUK',
            node: 'NODE_PETERNAKAN',
            kode_doc: kodeDOC,
            kode_kandang: kodeKandang,
            brand_doc: brandDOC,
            tipe_ayam: tipeAyam,
            tanggal_masuk: tanggalMasuk,
            jumlah_dipesan: jumlahDipesan,
            jumlah_diterima: jumlahDiterima,
            jumlah_mati_pra_kandang: jumlahMatiPraKandang || 0,
            jumlah_ditempatkan: jumlahDitempatkan || (jumlahDiterima - (jumlahMatiPraKandang || 0)),
            kondisi_awal: kondisiAwal
        },
        transaction
    });
}

/**
 * 4. LAPORAN_MORTALITY Block - Created when death/reject is reported
 */
async function createMortalityBlock(sequelize, { kodePeternakan, kodeCycle, kodeKandang, kodeStatusKematian, tanggalKejadian, jumlahMati, jumlahReject, keterangan, transaction = null }) {
    const mortStats = await calcMortalityRate(sequelize, kodeKandang, transaction);

    return await createBlock(sequelize, {
        kodePeternakan,
        kodeCycle,
        kodeKandang,
        tipeBlock: 'LAPORAN_MORTALITY',
        dataPayload: {
            event: 'LAPORAN_MORTALITY',
            node: 'NODE_PETERNAKAN',
            kode_status_kematian: kodeStatusKematian,
            kode_kandang: kodeKandang,
            tanggal_kejadian: tanggalKejadian,
            jumlah_mati: jumlahMati,
            jumlah_reject: jumlahReject || 0,
            keterangan: keterangan,
            cumulative_mati: mortStats.totalMati,
            cumulative_reject: mortStats.totalReject,
            initial_populasi: mortStats.initialPop,
            mortality_rate_percent: mortStats.mortalityRate
        },
        transaction
    });
}

/**
 * 5. PEMAKAIAN_OBAT Block - Created when medicine is used in a Kandang
 */
async function createPemakaianObatBlock(sequelize, { kodePeternakan, kodeCycle, kodeKandang, kodePemakaianObat, kodePerlengkapan, namaObat, jenisObat, dosis, jumlahObat, tanggalPenggunaan, transaction = null }) {
    return await createBlock(sequelize, {
        kodePeternakan,
        kodeCycle,
        kodeKandang,
        tipeBlock: 'PEMAKAIAN_OBAT',
        dataPayload: {
            event: 'PEMAKAIAN_OBAT',
            node: 'NODE_PETERNAKAN',
            kode_pemakaian_obat: kodePemakaianObat,
            kode_perlengkapan: kodePerlengkapan,
            nama_obat: namaObat || null,
            jenis_obat: jenisObat || null,
            dosis: dosis || null,
            jumlah_obat: jumlahObat,
            tanggal_penggunaan: tanggalPenggunaan
        },
        transaction
    });
}

/**
 * 6. PANEN / PANEN_DINI / GAGAL_PANEN Block - Created when harvest is recorded
 */
async function createHarvestBlock(sequelize, { kodePeternakan, kodeCycle, kodeKandang, kodePanen, tanggalPanen, totalBerat, totalHarga, statusPanenOverride = null, transaction = null }) {
    const mortStats = await calcMortalityRate(sequelize, kodeKandang, transaction);

    let tipeBlock = 'PANEN';
    let harvestStatus = 'PANEN_NORMAL';

    if (statusPanenOverride && ['PANEN', 'PANEN_DINI', 'GAGAL_PANEN'].includes(statusPanenOverride)) {
        tipeBlock = statusPanenOverride;
        harvestStatus = statusPanenOverride === 'PANEN' ? 'PANEN_NORMAL' : statusPanenOverride;
    } else {
        if (mortStats.mortalityRate >= 50) {
            tipeBlock = 'GAGAL_PANEN';
            harvestStatus = 'GAGAL_PANEN';
        } else if (mortStats.mortalityRate > MORTALITY_THRESHOLD) {
            tipeBlock = 'PANEN_DINI';
            harvestStatus = 'PANEN_DINI';
        }
    }

    const newChainStatus = tipeBlock === 'GAGAL_PANEN' ? 'FAILED' : 'COMPLETED';

    const block = await createBlock(sequelize, {
        kodePeternakan,
        kodeCycle,
        kodeKandang,
        tipeBlock,
        statusChain: newChainStatus,
        dataPayload: {
            event: tipeBlock,
            node: 'NODE_PETERNAKAN',
            harvest_status: harvestStatus,
            kode_panen: kodePanen,
            kode_kandang: kodeKandang,
            tanggal_panen: tanggalPanen,
            total_berat_kg: totalBerat,
            total_harga: totalHarga,
            mortality_snapshot: {
                initial_populasi: mortStats.initialPop,
                total_mati: mortStats.totalMati,
                total_reject: mortStats.totalReject,
                mortality_rate_percent: mortStats.mortalityRate,
                threshold_percent: MORTALITY_THRESHOLD
            }
        },
        transaction
    });

    const queryOpts = {};
    if (transaction) queryOpts.transaction = transaction;

    await sequelize.query(
        `UPDATE blockchainidentity SET StatusChain = :status, CompletedAt = NOW() WHERE KodeCycle = :kodeCycle`,
        { ...queryOpts, replacements: { status: newChainStatus, kodeCycle } }
    );

    return { ...block, harvestStatus, mortalityStats: mortStats };
}

/**
 * 7. TRANSFER_PROCESSOR Block - Created when Shipment + Nota Pengiriman to processor is made
 */
async function createTransferBlock(sequelize, { kodePeternakan, kodeCycle, kodeKandang, kodePengiriman, kodePanen, kodeNotaPengiriman, tanggalPengiriman, tanggalPenerimaan, perusahaanPengiriman, alamatTujuan, transaction = null }) {
    const queryOpts = { type: Sequelize.QueryTypes.SELECT };
    if (transaction) queryOpts.transaction = transaction;

    const [identity] = await sequelize.query(
        `SELECT KodeIdentity, GenesisHash, LatestBlockHash, TotalBlocks FROM blockchainidentity WHERE KodeCycle = :kodeCycle`,
        { ...queryOpts, replacements: { kodeCycle } }
    );

    const block = await createBlock(sequelize, {
        kodePeternakan,
        kodeCycle,
        kodeKandang,
        tipeBlock: 'TRANSFER_PROCESSOR',
        statusChain: 'TRANSFERRED',
        dataPayload: {
            event: 'TRANSFER_PROCESSOR',
            node: 'NODE_PETERNAKAN',
            transfer_to: 'NODE_PROCESSOR',
            kode_pengiriman: kodePengiriman,
            kode_panen: kodePanen,
            kode_nota_pengiriman: kodeNotaPengiriman,
            tanggal_pengiriman: tanggalPengiriman,
            tanggal_penerimaan: tanggalPenerimaan,
            perusahaan_pengiriman: perusahaanPengiriman,
            alamat_tujuan: alamatTujuan,
            chain_identity: identity ? {
                kode_identity: identity.KodeIdentity,
                genesis_hash: identity.GenesisHash,
                last_Cycle_hash: identity.LatestBlockHash,
                total_blocks_at_transfer: identity.TotalBlocks
            } : null
        },
        transaction
    });

    const updateOpts = {};
    if (transaction) updateOpts.transaction = transaction;

    await sequelize.query(
        `UPDATE blockchainidentity SET StatusChain = 'TRANSFERRED', CompletedAt = NOW() WHERE KodeCycle = :kodeCycle`,
        { ...updateOpts, replacements: { kodeCycle } }
    );

    return block;
}

/**
 * Validate entire chain integrity for a cycle (both hash link & payload integrity + optional EVM check)
 */
async function validateChain(sequelize, kodeCycle) {
    const blocks = await sequelize.query(
        `SELECT IdBlock, KodeBlock, BlockIndex, TipeBlock, PreviousHash, CurrentHash, DataPayload, Nonce, CreatedAt, StatusBlock 
         FROM ledger_peternakan 
         WHERE KodeCycle = :kodeCycle 
         ORDER BY BlockIndex ASC`,
        { type: Sequelize.QueryTypes.SELECT, replacements: { kodeCycle } }
    );

    if (blocks.length === 0) {
        return { valid: false, message: 'No blocks found for this cycle', totalBlocks: 0 };
    }

    let expectedPrevHash = GENESIS_PREV_HASH;

    for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i];

        // 1. Check previous hash link
        if (block.PreviousHash !== expectedPrevHash) {
            return {
                valid: false,
                message: `Chain broken at block ${i} (${block.KodeBlock}): PreviousHash mismatch. Expected ${expectedPrevHash.substring(0, 16)}..., got ${block.PreviousHash.substring(0, 16)}...`,
                brokenAtIndex: i,
                brokenBlock: block.KodeBlock,
                totalBlocks: blocks.length
            };
        }

        // 2. Check payload integrity (fail if JSON invalid or PayloadHash/_meta tampered)
        let payloadObj = block.DataPayload;
        if (typeof payloadObj === 'string') {
            try { payloadObj = JSON.parse(payloadObj); } catch (e) { payloadObj = null; }
        }
        if (!payloadObj || typeof payloadObj !== 'object') {
            return {
                valid: false,
                message: `Corrupted DataPayload at block ${i} (${block.KodeBlock})`,
                brokenAtIndex: i,
                brokenBlock: block.KodeBlock,
                totalBlocks: blocks.length
            };
        }
        const expectedPayloadHash = block.PayloadHash || (payloadObj._meta && payloadObj._meta.payloadHash);
        if (expectedPayloadHash) {
            const actualPayloadHash = computePayloadHash(payloadObj);
            if (actualPayloadHash !== expectedPayloadHash) {
                return {
                    valid: false,
                    message: `Data tampering detected at block ${i} (${block.KodeBlock}): DataPayload hash mismatch!`,
                    brokenAtIndex: i,
                    brokenBlock: block.KodeBlock,
                    totalBlocks: blocks.length
                };
            }
        }
        if (payloadObj._meta && payloadObj._meta.timestamp) {
            const recalculatedBlockHash = generateHash(
                block.BlockIndex,
                block.PreviousHash,
                block.TipeBlock,
                payloadObj,
                payloadObj._meta.timestamp,
                payloadObj._meta.nonce || 0
            );
            if (recalculatedBlockHash !== block.CurrentHash) {
                return {
                    valid: false,
                    message: `Hash tampering detected at block ${i} (${block.KodeBlock}): Recalculated hash does not match CurrentHash!`,
                    brokenAtIndex: i,
                    brokenBlock: block.KodeBlock,
                    totalBlocks: blocks.length
                };
            }
        }

        expectedPrevHash = block.CurrentHash;
    }

    let evmVerification = null;
    if (web3Client) {
        evmVerification = await web3Client.verifyChainOnEVM(generateKodeIdentity(kodeCycle));
    }

    return {
        valid: true,
        message: 'Chain integrity verified — all blocks are authentic and untampered.',
        totalBlocks: blocks.length,
        genesisHash: blocks[0].CurrentHash,
        latestHash: blocks[blocks.length - 1].CurrentHash,
        evmVerification
    };
}

/**
 * Get full traceability data for a cycle
 */
async function getTraceabilityData(sequelize, kodeCycle, kodePeternakan) {
    const [identity] = await sequelize.query(
        `SELECT bi.*, c.TanggalMulai, c.DurasiCycle, c.SisaHariPanen, p.NamaPeternakan, p.LokasiPeternakan
         FROM blockchainidentity bi
         JOIN cycle c ON bi.KodeCycle = c.KodeCycle
         JOIN peternakan p ON bi.KodePeternakan = p.KodePeternakan
         WHERE bi.KodeCycle = :kodeCycle AND bi.KodePeternakan = :kodePeternakan`,
        { type: Sequelize.QueryTypes.SELECT, replacements: { kodeCycle, kodePeternakan } }
    );

    if (!identity) return null;

    const blocks = await sequelize.query(
        `SELECT IdBlock, KodeBlock, BlockIndex, TipeBlock, PreviousHash, CurrentHash, DataPayload, Nonce, StatusBlock, CreatedAt, ValidatedAt, KodeKandang
         FROM ledger_peternakan
         WHERE KodeCycle = :kodeCycle AND KodePeternakan = :kodePeternakan
         ORDER BY BlockIndex ASC`,
        { type: Sequelize.QueryTypes.SELECT, replacements: { kodeCycle, kodePeternakan } }
    );

    const parsedBlocks = blocks.map(b => {
        let payload = b.DataPayload;
        if (typeof payload === 'string') {
            try { payload = JSON.parse(payload); } catch (e) { /* keep as string */ }
        }
        return { ...b, DataPayload: payload };
    });

    const validation = await validateChain(sequelize, kodeCycle);

    const timeline = parsedBlocks.map(b => ({
        index: b.BlockIndex,
        kodeBlock: b.KodeBlock,
        tipe: b.TipeBlock,
        timestamp: b.CreatedAt,
        hash: b.CurrentHash.substring(0, 16) + '...',
        fullHash: b.CurrentHash,
        prevHash: b.PreviousHash.substring(0, 16) + '...',
        fullPrevHash: b.PreviousHash,
        summary: buildBlockSummary(b.TipeBlock, b.DataPayload),
        payload: b.DataPayload,
        status: b.StatusBlock
    }));

    return {
        chain: {
            kodeIdentity: identity.KodeIdentity,
            kodeCycle: identity.KodeCycle,
            peternakan: identity.NamaPeternakan,
            lokasi: identity.LokasiPeternakan,
            tanggalMulai: identity.TanggalMulai,
            durasiCycle: identity.DurasiCycle,
            statusChain: identity.StatusChain,
            totalBlocks: identity.TotalBlocks,
            genesisHash: identity.GenesisHash,
            latestBlockHash: identity.LatestBlockHash,
            createdAt: identity.CreatedAt,
            completedAt: identity.CompletedAt
        },
        validation,
        timeline,
        nodeType: 'NODE_PETERNAKAN',
        nodeDescription: 'First Node in Supply Chain (Farm → Kurir → Processor → Retailer → Consumer)'
    };
}

function buildBlockSummary(tipeBlock, payload) {
    if (!payload || typeof payload !== 'object') return tipeBlock;
    switch (tipeBlock) {
        case 'GENESIS':
            return `Cycle #${payload.cycle_id} dimulai (${payload.durasi_cycle} hari)`;
        case 'KANDANG_AKTIF':
            return `Kandang ${payload.kode_kandang} aktif (${payload.panjang}x${payload.lebar}m, ${payload.lantai})`;
        case 'DOC_MASUK':
            return `${payload.jumlah_ditempatkan || payload.jumlah_diterima} ekor DOC (${payload.brand_doc || payload.tipe_ayam || 'DOC'}) masuk ${payload.kode_kandang}`;
        case 'LAPORAN_MORTALITY':
            return `Kematian: ${payload.jumlah_mati} mati, ${payload.jumlah_reject} reject (Mortality: ${payload.mortality_rate_percent}%)`;
        case 'PEMAKAIAN_OBAT':
            return `Obat ${payload.nama_obat || payload.kode_perlengkapan} (${payload.jenis_obat || '-'}) - ${payload.jumlah_obat} unit`;
        case 'PANEN':
            return `Panen sukses: ${payload.total_berat_kg} kg (Mortality: ${payload.mortality_snapshot?.mortality_rate_percent || 0}%)`;
        case 'PANEN_DINI':
            return `⚠️ Panen Dini: ${payload.total_berat_kg} kg (Mortality tinggi: ${payload.mortality_snapshot?.mortality_rate_percent || 0}%)`;
        case 'GAGAL_PANEN':
            return `❌ Gagal Panen (Mortality kritis: ${payload.mortality_snapshot?.mortality_rate_percent || 0}%)`;
        case 'TRANSFER_PROCESSOR':
            return `Transfer ke Processor via ${payload.perusahaan_pengiriman || 'Kurir'} → ${payload.alamat_tujuan || '-'}`;
        default:
            return tipeBlock;
    }
}

module.exports = {
    GENESIS_PREV_HASH,
    MORTALITY_THRESHOLD,
    generateHash,
    generateKodeIdentity,
    generateKodeBlock,
    getLastBlockInfo,
    calcMortalityRate,
    createBlock,
    createGenesisBlock,
    createKandangAktifBlock,
    createDocMasukBlock,
    createMortalityBlock,
    createPemakaianObatBlock,
    createHarvestBlock,
    createTransferBlock,
    validateChain,
    getTraceabilityData
};
