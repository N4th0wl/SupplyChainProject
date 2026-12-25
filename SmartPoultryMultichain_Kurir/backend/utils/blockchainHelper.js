// ============================================================================
// BLOCKCHAIN HELPER - Node Kurir (Hybrid Off-Chain + EVM On-Chain)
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

function generateKodeIdentity(kodePengiriman) {
    const num = String(kodePengiriman || '').replace(/\D/g, '').padStart(9, '0').slice(-12);
    return `CHAIN-KRR-${num}`;
}

function generateKodeBlock(kodePengiriman, blockIndex) {
    const num = String(kodePengiriman || '').replace(/\D/g, '').padStart(9, '0').slice(-9);
    return `BLK-KRR-${num}-${String(blockIndex).padStart(4, '0')}`;
}

/**
 * Get the previous hash and next block index for a pengiriman chain
 */
async function getLastBlockInfo(sequelize, kodePengiriman, transaction = null) {
    const opts = { type: Sequelize.QueryTypes.SELECT };
    if (transaction) opts.transaction = transaction;

    const lockClause = transaction ? ' FOR UPDATE' : '';
    const [lastBlock] = await sequelize.query(
        `SELECT BlockIndex, CurrentHash FROM ledger_kurir WHERE KodePengiriman = :kodePengiriman ORDER BY BlockIndex DESC LIMIT 1${lockClause}`,
        { ...opts, replacements: { kodePengiriman } }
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

async function anchorAndPersistEvm(sequelize, params) {
    if (!web3Client) return { onChain: false };
    try {
        const evmAnchor = await web3Client.anchorBlockToEVM(params);
        if (evmAnchor && evmAnchor.onChain) {
            await sequelize.query(
                `UPDATE ledger_kurir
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
                `UPDATE ledger_kurir SET EvmStatus = 'OFFCHAIN_FALLBACK' WHERE KodeBlock = :kodeBlock`,
                { replacements: { kodeBlock: params.kodeBlock } }
            );
        }
        return evmAnchor;
    } catch (_) {
        return { onChain: false };
    }
}

/**
 * Core function: Create a new block in ledger_kurir + anchor on EVM Smart Contract
 */
async function createBlock(sequelize, { kodePerusahaan, kodePengiriman, tipeBlock, dataPayload, statusChain = 'ACTIVE', transaction = null }) {
    const { previousHash, nextIndex } = await getLastBlockInfo(sequelize, kodePengiriman, transaction);

    const timestamp = new Date().toISOString();
    const nonce = 0;
    const payloadHash = computePayloadHash(dataPayload);
    const currentHash = generateHash(nextIndex, previousHash, tipeBlock, dataPayload, timestamp, nonce);
    const kodeBlock = generateKodeBlock(kodePengiriman, nextIndex);
    const kodeIdentity = generateKodeIdentity(kodePengiriman);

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

    await sequelize.query(
        `INSERT INTO ledger_kurir 
         (KodeBlock, KodePerusahaan, KodePengiriman, TipeBlock, BlockIndex, PreviousHash, CurrentHash, DataPayload, PayloadHash, Nonce, EvmStatus, StatusBlock, CreatedAt, ValidatedAt) 
         VALUES (:kodeBlock, :kodePerusahaan, :kodePengiriman, :tipeBlock, :blockIndex, :previousHash, :currentHash, :dataPayload, :payloadHash, :nonce, 'PENDING', 'VALIDATED', NOW(), NOW())`,
        {
            ...queryOpts,
            replacements: {
                kodeBlock,
                kodePerusahaan,
                kodePengiriman,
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

    await sequelize.query(
        `UPDATE blockchainidentity 
         SET LatestBlockHash = :currentHash, TotalBlocks = (SELECT COUNT(*) FROM ledger_kurir WHERE KodePengiriman = :kodePengiriman) 
         WHERE KodePengiriman = :kodePengiriman`,
        {
            ...queryOpts,
            replacements: { currentHash, kodePengiriman }
        }
    );

    const isLeg2 = tipeBlock === 'PICKUP_PROCESSOR' || tipeBlock === 'DELIVERY_RETAILER';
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
        nodeType: isLeg2 ? 'NODE_KURIR_LEG2' : 'NODE_KURIR_LEG1',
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
 * 1. GENESIS Block - Created when a new Pengiriman starts
 */
async function createGenesisBlock(sequelize, {
    kodePerusahaan, kodePengiriman, tipePengiriman, asalPengirim, tujuanPenerima,
    kodeKurir, namaKurir, tanggalPickup, referensiEksternal,
    upstreamChainHash = null, upstreamCycleId = null, kodeCycleFarm = null, transaction = null
}) {
    const timestamp = new Date().toISOString();
    const kodeIdentity = generateKodeIdentity(kodePengiriman);
    const kodeBlock = generateKodeBlock(kodePengiriman, 0);

    const prevHash = upstreamChainHash || GENESIS_PREV_HASH;
    const isProcessorOrigin = tipePengiriman === 'PROCESSOR_TO_RETAILER';
    const upstreamNodeType = upstreamChainHash
        ? (isProcessorOrigin ? 'NODE_PROCESSOR' : 'NODE_PETERNAKAN')
        : null;

    const resolvedCycleId = kodeCycleFarm || upstreamCycleId;

    const dataPayload = {
        event: 'GENESIS',
        node: 'NODE_KURIR',
        pengiriman_id: kodePengiriman,
        tipe_pengiriman: tipePengiriman,
        asal_pengirim: asalPengirim,
        tujuan_penerima: tujuanPenerima,
        kode_kurir: kodeKurir,
        nama_kurir: namaKurir || null,
        tanggal_pickup: tanggalPickup,
        referensi_eksternal: referensiEksternal || null,
        upstream_link: upstreamChainHash ? {
            upstream_node: upstreamNodeType,
            upstream_id: upstreamCycleId,
            upstream_cycle_id: resolvedCycleId,
            upstream_last_hash: upstreamChainHash
        } : null
    };

    const payloadHash = computePayloadHash(dataPayload);
    const genesisHash = generateHash(0, prevHash, 'GENESIS', dataPayload, timestamp, 0);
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

    await sequelize.query(
        `INSERT INTO blockchainidentity 
         (KodeIdentity, KodePerusahaan, KodePengiriman, GenesisHash, LatestBlockHash, TotalBlocks, StatusChain, UpstreamChainHash, UpstreamNodeType, UpstreamCycleId, CreatedAt) 
         VALUES (:kodeIdentity, :kodePerusahaan, :kodePengiriman, :genesisHash, :genesisHash, 1, 'ACTIVE', :upstreamChainHash, :upstreamNodeType, :upstreamCycleId, NOW())`,
        {
            ...queryOpts,
            replacements: {
                kodeIdentity,
                kodePerusahaan,
                kodePengiriman,
                genesisHash,
                upstreamChainHash: upstreamChainHash || null,
                upstreamNodeType: upstreamNodeType,
                upstreamCycleId: resolvedCycleId || null
            }
        }
    );

    await sequelize.query(
        `INSERT INTO ledger_kurir 
         (KodeBlock, KodePerusahaan, KodePengiriman, TipeBlock, BlockIndex, PreviousHash, CurrentHash, DataPayload, PayloadHash, Nonce, EvmStatus, StatusBlock, CreatedAt, ValidatedAt) 
         VALUES (:kodeBlock, :kodePerusahaan, :kodePengiriman, 'GENESIS', 0, :previousHash, :currentHash, :dataPayload, :payloadHash, 0, 'PENDING', 'VALIDATED', NOW(), NOW())`,
        {
            ...queryOpts,
            replacements: {
                kodeBlock,
                kodePerusahaan,
                kodePengiriman,
                previousHash: prevHash,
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
        previousHash: prevHash,
        currentHash: genesisHash,
        dataPayload: enrichedPayload,
        upstreamChainId: resolvedCycleId ? `CHAIN-${String(resolvedCycleId).padStart(6, '0')}` : '',
        upstreamChainHash: upstreamChainHash || '',
        nodeType: isProcessorOrigin ? 'NODE_KURIR_LEG2' : 'NODE_KURIR_LEG1',
        statusChain: 'ACTIVE'
    };

    let evmAnchor = { onChain: false };
    if (transaction && typeof transaction.afterCommit === 'function') {
        transaction.afterCommit(() => {
            anchorAndPersistEvm(sequelize, evmParams);
        });
    } else {
        evmAnchor = await anchorAndPersistEvm(sequelize, evmParams);
    }

    return { kodeIdentity, kodeBlock, genesisHash, upstreamLinked: !!upstreamChainHash, evmAnchor };
}

/**
 * 2.LINK_UPSTREAM Block - Created when an existing pengiriman is manually linked to upstream peternakan chain
 */
async function createLinkUpstreamBlock(sequelize, { kodePerusahaan, kodePengiriman, upstreamChainHash, upstreamCycleId, peternakanInfo = {}, transaction = null }) {
    const queryOpts = {};
    if (transaction) queryOpts.transaction = transaction;

    await sequelize.query(
        `UPDATE blockchainidentity 
         SET UpstreamChainHash = :upstreamChainHash, UpstreamNodeType = 'NODE_PETERNAKAN', UpstreamCycleId = :upstreamCycleId 
         WHERE KodePengiriman = :kodePengiriman`,
        { ...queryOpts, replacements: { upstreamChainHash, upstreamCycleId, kodePengiriman } }
    );

    await sequelize.query(
        `UPDATE pengiriman SET UpstreamCycleId = :upstreamCycleId WHERE KodePengiriman = :kodePengiriman`,
        { ...queryOpts, replacements: { upstreamCycleId, kodePengiriman } }
    );

    return await createBlock(sequelize, {
        kodePerusahaan,
        kodePengiriman,
        tipeBlock: 'LINK_UPSTREAM',
        dataPayload: {
            event: 'LINK_UPSTREAM',
            node: 'NODE_KURIR',
            linked_to_node: 'NODE_PETERNAKAN',
            upstream_cycle_id: upstreamCycleId,
            upstream_last_hash: upstreamChainHash,
            peternakan_name: peternakanInfo.namaPeternakan || null,
            peternakan_lokasi: peternakanInfo.lokasi || null,
            linked_at: new Date().toISOString()
        },
        transaction
    });
}

/**
 * 3. PICKUP Block - Created when Bukti Tanda Terima is recorded
 */
async function createPickupBlock(sequelize, { kodePerusahaan, kodePengiriman, tipePengiriman, kodeBukti, tanggalTerima, namaPengirim, namaPenerima, jumlahBarang, beratTotal, keterangan, transaction = null }) {
    const tipeBlock = tipePengiriman === 'FARM_TO_PROCESSOR' ? 'PICKUP_FARM' : 'PICKUP_PROCESSOR';

    return await createBlock(sequelize, {
        kodePerusahaan,
        kodePengiriman,
        tipeBlock,
        dataPayload: {
            event: tipeBlock,
            node: 'NODE_KURIR',
            pickup_from: tipePengiriman === 'FARM_TO_PROCESSOR' ? 'NODE_PETERNAKAN' : 'NODE_PROCESSOR',
            kode_bukti: kodeBukti,
            kode_pengiriman: kodePengiriman,
            tanggal_terima: tanggalTerima,
            nama_pengirim: namaPengirim,
            nama_penerima: namaPenerima,
            jumlah_barang: jumlahBarang,
            berat_total_kg: beratTotal,
            keterangan: keterangan || null
        },
        transaction
    });
}

/**
 * 4. DELIVERY Block - Created when Nota Pengiriman Kurir is recorded
 */
async function createDeliveryBlock(sequelize, { kodePerusahaan, kodePengiriman, tipePengiriman, kodeNota, tanggalSampai, namaPenerima, kondisiBarang, keterangan, transaction = null }) {
    const tipeBlock = tipePengiriman === 'FARM_TO_PROCESSOR' ? 'DELIVERY_PROCESSOR' : 'DELIVERY_RETAILER';

    const queryOpts = { type: Sequelize.QueryTypes.SELECT };
    if (transaction) queryOpts.transaction = transaction;

    const [identity] = await sequelize.query(
        `SELECT KodeIdentity, GenesisHash, LatestBlockHash, TotalBlocks, UpstreamChainHash, UpstreamCycleId FROM blockchainidentity WHERE KodePengiriman = :kodePengiriman`,
        { ...queryOpts, replacements: { kodePengiriman } }
    );

    const newStatus = kondisiBarang === 'RUSAK_TOTAL' ? 'FAILED' : 'COMPLETED';

    const block = await createBlock(sequelize, {
        kodePerusahaan,
        kodePengiriman,
        tipeBlock,
        statusChain: newStatus,
        dataPayload: {
            event: tipeBlock,
            node: 'NODE_KURIR',
            delivered_to: tipePengiriman === 'FARM_TO_PROCESSOR' ? 'NODE_PROCESSOR' : 'NODE_RETAILER',
            kode_nota: kodeNota,
            kode_pengiriman: kodePengiriman,
            tanggal_sampai: tanggalSampai,
            nama_penerima: namaPenerima,
            kondisi_barang: kondisiBarang,
            keterangan: keterangan || null,
            chain_identity: identity ? {
                kode_identity: identity.KodeIdentity,
                genesis_hash: identity.GenesisHash,
                last_kurir_hash: identity.LatestBlockHash,
                total_blocks_at_delivery: identity.TotalBlocks,
                upstream_chain_hash: identity.UpstreamChainHash,
                upstream_cycle_id: identity.UpstreamCycleId
            } : null
        },
        transaction
    });

    const updateOpts = {};
    if (transaction) updateOpts.transaction = transaction;

    await sequelize.query(
        `UPDATE blockchainidentity SET StatusChain = :status, CompletedAt = NOW() WHERE KodePengiriman = :kodePengiriman`,
        { ...updateOpts, replacements: { status: newStatus, kodePengiriman } }
    );

    return block;
}

/**
 * Validate entire chain integrity for a pengiriman
 */
async function validateChain(sequelize, kodePengiriman) {
    const [identity] = await sequelize.query(
        `SELECT UpstreamChainHash, KodeIdentity FROM blockchainidentity WHERE KodePengiriman = :kodePengiriman`,
        { type: Sequelize.QueryTypes.SELECT, replacements: { kodePengiriman } }
    );

    const blocks = await sequelize.query(
        `SELECT IdBlock, KodeBlock, BlockIndex, TipeBlock, PreviousHash, CurrentHash, DataPayload, Nonce, CreatedAt, StatusBlock 
         FROM ledger_kurir 
         WHERE KodePengiriman = :kodePengiriman 
         ORDER BY BlockIndex ASC`,
        { type: Sequelize.QueryTypes.SELECT, replacements: { kodePengiriman } }
    );

    if (blocks.length === 0) {
        return { valid: false, message: 'No blocks found for this pengiriman', totalBlocks: 0 };
    }

    const hasPostGenesisLinkBlock = blocks.some(b => b.TipeBlock === 'LINK_UPSTREAM');
    let expectedPrevHash = (identity && identity.UpstreamChainHash && !(hasPostGenesisLinkBlock && blocks[0].PreviousHash === GENESIS_PREV_HASH))
        ? identity.UpstreamChainHash
        : GENESIS_PREV_HASH;

    for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i];

        if (block.PreviousHash !== expectedPrevHash) {
            return {
                valid: false,
                message: `Chain broken at block ${i} (${block.KodeBlock}): PreviousHash mismatch. Expected ${expectedPrevHash.substring(0, 16)}..., got ${block.PreviousHash.substring(0, 16)}...`,
                brokenAtIndex: i,
                brokenBlock: block.KodeBlock,
                totalBlocks: blocks.length
            };
        }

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
    if (web3Client && identity && identity.KodeIdentity) {
        evmVerification = await web3Client.verifyChainOnEVM(identity.KodeIdentity);
    }

    return {
        valid: true,
        message: 'Chain integrity verified — all blocks are authentic and untampered.',
        totalBlocks: blocks.length,
        genesisHash: blocks[0].CurrentHash,
        latestHash: blocks[blocks.length - 1].CurrentHash,
        upstreamLinked: !!(identity && identity.UpstreamChainHash),
        upstreamHash: identity ? identity.UpstreamChainHash : null,
        evmVerification
    };
}

/**
 * Get full traceability data for a pengiriman (includes upstream peternakan data if linked)
 */
async function getTraceabilityData(sequelize, kodePengiriman, kodePerusahaan = null) {
    const wherePerusahaan = kodePerusahaan ? 'AND bi.KodePerusahaan = :kodePerusahaan' : '';
    const [identity] = await sequelize.query(
        `SELECT bi.*, p.TipePengiriman, p.AsalPengirim, p.TujuanPenerima, p.TanggalPickup, p.StatusPengiriman, p.ReferensiEksternal,
                pk.NamaPerusahaan, pk.AlamatPerusahaan
         FROM blockchainidentity bi
         JOIN pengiriman p ON bi.KodePengiriman = p.KodePengiriman
         JOIN perusahaankurir pk ON bi.KodePerusahaan = pk.KodePerusahaan
         WHERE bi.KodePengiriman = :kodePengiriman ${wherePerusahaan}`,
        { type: Sequelize.QueryTypes.SELECT, replacements: { kodePengiriman, kodePerusahaan } }
    );

    if (!identity) return null;

    const whereLedgerPerusahaan = kodePerusahaan ? 'AND KodePerusahaan = :kodePerusahaan' : '';
    const blocks = await sequelize.query(
        `SELECT IdBlock, KodeBlock, BlockIndex, TipeBlock, PreviousHash, CurrentHash, DataPayload, Nonce, StatusBlock, CreatedAt, ValidatedAt
         FROM ledger_kurir
         WHERE KodePengiriman = :kodePengiriman ${whereLedgerPerusahaan}
         ORDER BY BlockIndex ASC`,
        { type: Sequelize.QueryTypes.SELECT, replacements: { kodePengiriman, kodePerusahaan } }
    );

    const parsedBlocks = blocks.map(b => {
        let payload = b.DataPayload;
        if (typeof payload === 'string') {
            try { payload = JSON.parse(payload); } catch (e) { /* keep as string */ }
        }
        return { ...b, DataPayload: payload };
    });

    const validation = await validateChain(sequelize, kodePengiriman);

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
        status: b.StatusBlock,
        node: 'NODE_KURIR'
    }));

    let upstreamChain = null;
    if (identity.UpstreamCycleId) {
        try {
            const crossChain = require('../config/peternakanDatabase');
            upstreamChain = await crossChain.getPeternakanBlockchainByCycle(identity.UpstreamCycleId);
        } catch (err) {
            console.error('Could not fetch upstream chain:', err.message);
        }
    }

    return {
        chain: {
            kodeIdentity: identity.KodeIdentity,
            kodePengiriman: identity.KodePengiriman,
            perusahaan: identity.NamaPerusahaan,
            alamatPerusahaan: identity.AlamatPerusahaan,
            tipePengiriman: identity.TipePengiriman,
            asalPengirim: identity.AsalPengirim,
            tujuanPenerima: identity.TujuanPenerima,
            tanggalPickup: identity.TanggalPickup,
            statusPengiriman: identity.StatusPengiriman,
            referensiEksternal: identity.ReferensiEksternal,
            statusChain: identity.StatusChain,
            totalBlocks: identity.TotalBlocks,
            genesisHash: identity.GenesisHash,
            latestBlockHash: identity.LatestBlockHash,
            upstreamChainHash: identity.UpstreamChainHash,
            upstreamNodeType: identity.UpstreamNodeType,
            upstreamCycleId: identity.UpstreamCycleId,
            createdAt: identity.CreatedAt,
            completedAt: identity.CompletedAt
        },
        validation,
        timeline,
        upstreamChain,
        nodeType: 'NODE_KURIR',
        nodeDescription: 'Courier / Logistics Node in Supply Chain (Farm → [Kurir] → Processor → [Kurir] → Retailer)'
    };
}

function buildBlockSummary(tipeBlock, payload) {
    if (!payload || typeof payload !== 'object') return tipeBlock;
    switch (tipeBlock) {
        case 'GENESIS':
            return `Pengiriman ${payload.pengiriman_id} dibuat (${payload.asal_pengirim} → ${payload.tujuan_penerima})${payload.upstream_link ? ' 🔗 Linked to Farm Chain' : ''}`;
        case 'LINK_UPSTREAM':
            return `🔗 Linked ke Peternakan Cycle #${payload.upstream_cycle_id} (${payload.peternakan_name || 'Farm'})`;
        case 'PICKUP_FARM':
            return `Pickup dari Peternakan (${payload.nama_pengirim}): ${payload.jumlah_barang || '?'} ekor, ${payload.berat_total_kg || '?'} kg`;
        case 'PICKUP_PROCESSOR':
            return `Pickup dari Processor (${payload.nama_pengirim}): ${payload.jumlah_barang || '?'} pack, ${payload.berat_total_kg || '?'} kg`;
        case 'DELIVERY_PROCESSOR':
            return `Diterima Processor (${payload.nama_penerima}) — Kondisi: ${payload.kondisi_barang}`;
        case 'DELIVERY_RETAILER':
            return `Diterima Retailer (${payload.nama_penerima}) — Kondisi: ${payload.kondisi_barang}`;
        default:
            return tipeBlock;
    }
}

async function getCrossChainTraceability(sequelize, kodePengiriman, kodePerusahaan = null) {
    const kurirData = await getTraceabilityData(sequelize, kodePengiriman, kodePerusahaan);
    if (!kurirData) return null;

    let unifiedTimeline = [];
    if (kurirData.upstreamChain && Array.isArray(kurirData.upstreamChain.blocks)) {
        const farmTimeline = kurirData.upstreamChain.blocks.map(b => ({
            index: b.BlockIndex,
            kodeBlock: b.KodeBlock,
            tipe: b.TipeBlock,
            timestamp: b.CreatedAt,
            hash: b.CurrentHash ? b.CurrentHash.substring(0, 16) + '...' : '',
            fullHash: b.CurrentHash,
            prevHash: b.PreviousHash ? b.PreviousHash.substring(0, 16) + '...' : '',
            fullPrevHash: b.PreviousHash,
            summary: b.TipeBlock,
            payload: b.DataPayload,
            status: b.StatusBlock,
            node: 'NODE_PETERNAKAN',
            nodeLabel: `Peternakan (${kurirData.upstreamChain.chain?.peternakan || 'Farm'})`
        }));
        unifiedTimeline = [...farmTimeline];
    }

    const kurirTimeline = (kurirData.timeline || []).map(t => ({
        ...t,
        nodeLabel: `Kurir (${kurirData.chain.perusahaan})`
    }));

    unifiedTimeline = [...unifiedTimeline, ...kurirTimeline];

    return {
        ...kurirData,
        unifiedTimeline
    };
}

const createPickupFarmBlock = (sequelize, opts) =>
    createPickupBlock(sequelize, { ...opts, tipePengiriman: 'FARM_TO_PROCESSOR' });

const createPickupProcessorBlock = (sequelize, opts) =>
    createPickupBlock(sequelize, { ...opts, tipePengiriman: 'PROCESSOR_TO_RETAILER' });

const createDeliveryProcessorBlock = (sequelize, opts) =>
    createDeliveryBlock(sequelize, { ...opts, tipePengiriman: 'FARM_TO_PROCESSOR' });

const createDeliveryRetailerBlock = (sequelize, opts) =>
    createDeliveryBlock(sequelize, { ...opts, tipePengiriman: 'PROCESSOR_TO_RETAILER' });

module.exports = {
    GENESIS_PREV_HASH,
    generateHash,
    generateKodeIdentity,
    generateKodeBlock,
    getLastBlockInfo,
    createBlock,
    createGenesisBlock,
    createLinkUpstreamBlock,
    createPickupBlock,
    createPickupFarmBlock,
    createPickupProcessorBlock,
    createDeliveryBlock,
    createDeliveryProcessorBlock,
    createDeliveryRetailerBlock,
    validateChain,
    getTraceabilityData,
    getCrossChainTraceability
};
