// ============================================================================
// BLOCKCHAIN HELPER - Hybrid Off-Chain & EVM On-Chain Ledger for Node Retailer
// ============================================================================
// Block identity = Order (linked to Kurir Leg 2's chain)
// Multi-chain: Peternakan → Kurir Leg1 → Processor → Kurir Leg2 → Retailer
// ============================================================================

const crypto = require('crypto');
const path = require('path');

let web3Client = null;
try {
    web3Client = require(path.resolve(__dirname, '../../../../blockchain/client/web3Client'));
} catch (e) {
    // Fallback if running in isolated container without root blockchain folder
}

// Genesis hash constant
const GENESIS_PREV_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

/**
 * Generate SHA-256 hash from block components
 */
function generateHash(blockIndex, previousHash, tipeBlock, dataPayload, timestamp, nonce) {
    const payloadStr = typeof dataPayload === 'string' ? dataPayload : JSON.stringify(dataPayload);
    const input = `${blockIndex || 0}${previousHash || ''}${tipeBlock || ''}${payloadStr}${timestamp || ''}${nonce || 0}`;
    return crypto.createHash('sha256').update(input).digest('hex');
}

function canonicalStringify(obj, excludeMeta = false) {
    if (obj === null || typeof obj !== 'object') {
        return JSON.stringify(obj);
    }
    if (typeof obj.toJSON === 'function') {
        return canonicalStringify(obj.toJSON(), excludeMeta);
    }
    if (Array.isArray(obj)) {
        return '[' + obj.map(item => (
            item === undefined || typeof item === 'function' || typeof item === 'symbol'
                ? 'null'
                : canonicalStringify(item, excludeMeta)
        )).join(',') + ']';
    }
    const keys = Object.keys(obj)
        .filter(k => (!excludeMeta || (k !== '_meta' && k !== '_evm')) && obj[k] !== undefined && typeof obj[k] !== 'function' && typeof obj[k] !== 'symbol')
        .sort();
    return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalStringify(obj[k], excludeMeta)).join(',') + '}';
}

function hashPayload(corePayload) {
    const obj = typeof corePayload === 'string' ? JSON.parse(corePayload) : (corePayload || {});
    return crypto.createHash('sha256').update(canonicalStringify(obj, true)).digest('hex');
}

/**
 * Get the previous hash for a given identity chain.
 * If no blocks exist yet (genesis), returns the upstream (Kurir Leg 2 or Processor) last block hash
 * to maintain cross-chain hash continuity.
 */
async function getPreviousHash(sequelize, idIdentity, transaction = null) {
    const opts = { type: sequelize.QueryTypes.SELECT };
    if (transaction) opts.transaction = transaction;
    const lockClause = transaction ? ' FOR UPDATE' : '';

    const [result] = await sequelize.query(
        `SELECT CurrentHash FROM ledger_retailer 
         WHERE IdIdentity = :idIdentity 
         ORDER BY BlockIndex DESC LIMIT 1${lockClause}`,
        { ...opts, replacements: { idIdentity } }
    );

    if (result) return result.CurrentHash;

    // No blocks yet - check if there's an upstream (Kurir Leg 2 or Processor) chain hash for continuity
    const [identity] = await sequelize.query(
        `SELECT KurirLastBlockHash, ProcessorLastBlockHash FROM blockchainidentity 
         WHERE IdIdentity = :idIdentity LIMIT 1${lockClause}`,
        { ...opts, replacements: { idIdentity } }
    );

    return (identity && (identity.KurirLastBlockHash || identity.ProcessorLastBlockHash))
        ? (identity.KurirLastBlockHash || identity.ProcessorLastBlockHash)
        : GENESIS_PREV_HASH;
}

/**
 * Get next block index for an identity chain
 */
async function getNextBlockIndex(sequelize, idIdentity, transaction = null) {
    const opts = { type: sequelize.QueryTypes.SELECT };
    if (transaction) opts.transaction = transaction;
    const lockClause = transaction ? ' FOR UPDATE' : '';

    const [result] = await sequelize.query(
        `SELECT COALESCE(MAX(BlockIndex), -1) + 1 AS nextIndex 
         FROM ledger_retailer 
         WHERE IdIdentity = :idIdentity${lockClause}`,
        { ...opts, replacements: { idIdentity } }
    );

    return result ? result.nextIndex : 0;
}

/**
 * Create a new block in the ledger and anchor to EVM Smart Contract
 */
async function createBlock(sequelize, { idIdentity, idOrder, idGudang, idPenjualan, tipeBlock, dataPayload, kodeBlock, transaction = null }) {
    const blockIndex = await getNextBlockIndex(sequelize, idIdentity, transaction);
    const previousHash = await getPreviousHash(sequelize, idIdentity, transaction);

    const timestamp = new Date().toISOString().replace('T', ' ').substring(0, 19);
    const nonce = 0;

    const payloadHash = hashPayload(dataPayload);
    const enrichedPayload = {
        ...dataPayload,
        _meta: {
            payloadHash,
            timestamp,
            nonce
        }
    };
    const payloadStr = canonicalStringify(enrichedPayload);
    const currentHash = generateHash(blockIndex, previousHash, tipeBlock, payloadStr, timestamp, nonce);

    const selectOpts = { type: sequelize.QueryTypes.SELECT };
    if (transaction) selectOpts.transaction = transaction;

    const [identityRow] = await sequelize.query(
        `SELECT IdRetailer, KodeIdentity, KodePengirimanKurir, KurirLastBlockHash, ProcessorLastBlockHash FROM blockchainidentity WHERE IdIdentity = :idIdentity LIMIT 1`,
        { ...selectOpts, replacements: { idIdentity } }
    );
    const idRetailer = identityRow ? identityRow.IdRetailer : null;

    const queryOpts = {};
    if (transaction) queryOpts.transaction = transaction;

    await sequelize.query(
        `INSERT INTO ledger_retailer 
         (KodeBlock, IdIdentity, IdRetailer, IdOrder, IdGudang, IdPenjualan, TipeBlock, BlockIndex, PreviousHash, CurrentHash, DataPayload, PayloadHash, Nonce, EvmStatus, StatusBlock, CreatedAt, ValidatedAt) 
         VALUES (:kodeBlock, :idIdentity, :idRetailer, :idOrder, :idGudang, :idPenjualan, :tipeBlock, :blockIndex, :previousHash, :currentHash, :dataPayload, :payloadHash, :nonce, 'PENDING', 'VALIDATED', :createdAt, :createdAt)`,
        {
            ...queryOpts,
            replacements: {
                kodeBlock,
                idIdentity,
                idRetailer,
                idOrder: idOrder || null,
                idGudang: idGudang || null,
                idPenjualan: idPenjualan || null,
                tipeBlock,
                blockIndex,
                previousHash,
                currentHash,
                dataPayload: JSON.stringify(enrichedPayload),
                payloadHash,
                nonce,
                createdAt: new Date()
            }
        }
    );

    if (web3Client) {
        const evmParams = {
            chainId: identityRow?.KodeIdentity || `CHAIN-RET-${idIdentity}`,
            kodeBlock,
            blockIndex,
            tipeBlock,
            previousHash,
            currentHash,
            dataPayload: enrichedPayload,
            upstreamChainId: identityRow?.KodePengirimanKurir || '',
            upstreamChainHash: blockIndex === 0 ? (identityRow?.KurirLastBlockHash || identityRow?.ProcessorLastBlockHash || '') : '',
            nodeType: 'NODE_RETAILER',
            statusChain: 'ACTIVE'
        };
        const runAnchor = async () => {
            try {
                const evmReceipt = await web3Client.anchorBlockToEVM(evmParams);
                if (evmReceipt && evmReceipt.onChain) {
                    await sequelize.query(
                        `UPDATE ledger_retailer
                         SET EvmTxHash = :txHash, EvmBlockNumber = :blockNumber, EvmNetwork = :network,
                             EvmContractAddress = :contractAddress, EvmStatus = 'ANCHORED', AnchoredAt = NOW()
                         WHERE KodeBlock = :kodeBlock`,
                        {
                            replacements: {
                                txHash: evmReceipt.txHash,
                                blockNumber: evmReceipt.blockNumber || null,
                                network: evmReceipt.network || null,
                                contractAddress: evmReceipt.contractAddress || null,
                                kodeBlock
                            }
                        }
                    );
                } else {
                    await sequelize.query(
                        `UPDATE ledger_retailer SET EvmStatus = 'OFFCHAIN_FALLBACK' WHERE KodeBlock = :kodeBlock`,
                        { replacements: { kodeBlock } }
                    );
                }
            } catch (_) {
                // Non-fatal
            }
        };
        if (transaction && typeof transaction.afterCommit === 'function') {
            transaction.afterCommit(() => { runAnchor(); });
        } else {
            await runAnchor();
        }
    }

    // Update BlockchainIdentity (use COUNT(*) to avoid double-increment with DB trigger trg_ledger_retailer_after_insert, and sync GenesisHash on block 0)
    await sequelize.query(
        `UPDATE blockchainidentity 
         SET GenesisHash = CASE WHEN :blockIndex = 0 THEN :currentHash ELSE GenesisHash END,
             LatestBlockHash = :currentHash,
             TotalBlocks = (SELECT COUNT(*) FROM ledger_retailer WHERE IdIdentity = :idIdentity)
         WHERE IdIdentity = :idIdentity`,
        {
            ...queryOpts,
            replacements: { blockIndex, currentHash, idIdentity }
        }
    );

    return { kodeBlock, blockIndex, previousHash, currentHash, tipeBlock, evm: enrichedPayload._evm };
}

// ============================================================================
// HIGH-LEVEL BLOCKCHAIN EVENT FUNCTIONS
// ============================================================================

async function createReceiveFromCourierBlock(sequelize, {
    idIdentity, idOrder, kodeBlock,
    kodeOrder, namaProcessor, namaProduk,
    jumlahDiterima, penerimaOrder, tanggalDiterima, kondisiTerima,
    kodePengirimanKurir, kurirLastBlockHash,
    transaction = null
}) {
    return await createBlock(sequelize, {
        idIdentity,
        idOrder,
        idGudang: null,
        idPenjualan: null,
        tipeBlock: 'RECEIVE_FROM_COURIER',
        kodeBlock,
        dataPayload: {
            event: 'RECEIVE_FROM_COURIER',
            node: 'NODE_RETAILER',
            kode_order: kodeOrder,
            nama_processor: namaProcessor,
            nama_produk: namaProduk,
            jumlah_diterima: jumlahDiterima,
            penerima_order: penerimaOrder,
            tanggal_diterima: tanggalDiterima,
            kondisi_terima: kondisiTerima,
            link_kurir_chain: {
                kode_pengiriman_kurir: kodePengirimanKurir || null,
                kurir_last_block_hash: kurirLastBlockHash || null,
                previous_node: 'NODE_KURIR'
            }
        },
        transaction
    });
}

async function createNotaPenerimaanBlock(sequelize, {
    idIdentity, idOrder, kodeBlock,
    kodeNotaPenerimaan, kodeNotaPengirimanKurir,
    namaPengirim, namaPenerima,
    jumlahDikirim, jumlahDiterima, jumlahRusak,
    kondisiBarang, suhuSaatTerima, tanggalPenerimaan,
    transaction = null
}) {
    return await createBlock(sequelize, {
        idIdentity,
        idOrder,
        idGudang: null,
        idPenjualan: null,
        tipeBlock: 'NOTA_PENERIMAAN',
        kodeBlock,
        dataPayload: {
            event: 'NOTA_PENERIMAAN',
            node: 'NODE_RETAILER',
            kode_nota_penerimaan: kodeNotaPenerimaan,
            kode_nota_pengiriman_kurir: kodeNotaPengirimanKurir || null,
            nama_pengirim: namaPengirim,
            nama_penerima: namaPenerima,
            jumlah_dikirim: jumlahDikirim,
            jumlah_diterima: jumlahDiterima,
            jumlah_rusak: jumlahRusak || 0,
            kondisi_barang: kondisiBarang,
            suhu_saat_terima: suhuSaatTerima,
            tanggal_penerimaan: tanggalPenerimaan,
            selisih: (jumlahDikirim || 0) - (jumlahDiterima || 0)
        },
        transaction
    });
}

async function createStockInBlock(sequelize, {
    idIdentity, idOrder, idGudang, kodeBlock,
    kodeGudang, namaProduk, jenisProduk,
    jumlahMasuk, satuan, tanggalMasuk,
    transaction = null
}) {
    return await createBlock(sequelize, {
        idIdentity,
        idOrder,
        idGudang,
        idPenjualan: null,
        tipeBlock: 'STOCK_IN',
        kodeBlock,
        dataPayload: {
            event: 'STOCK_IN',
            node: 'NODE_RETAILER',
            kode_gudang: kodeGudang,
            nama_produk: namaProduk,
            jenis_produk: jenisProduk,
            jumlah_masuk: jumlahMasuk,
            satuan: satuan,
            tanggal_masuk: tanggalMasuk
        },
        transaction
    });
}

async function createSaleRecordedBlock(sequelize, {
    idIdentity, idPenjualan, kodeBlock,
    kodePenjualan, tanggalPenjualan, namaPembeli,
    totalItem, totalHarga, metodePembayaran, items,
    transaction = null
}) {
    return await createBlock(sequelize, {
        idIdentity,
        idOrder: null,
        idGudang: null,
        idPenjualan,
        tipeBlock: 'SALE_RECORDED',
        kodeBlock,
        dataPayload: {
            event: 'SALE_RECORDED',
            node: 'NODE_RETAILER',
            kode_penjualan: kodePenjualan,
            tanggal_penjualan: tanggalPenjualan,
            nama_pembeli: namaPembeli || 'Umum',
            total_item: totalItem,
            total_harga: totalHarga,
            metode_pembayaran: metodePembayaran,
            items: items
        },
        transaction
    });
}

/**
 * Validate chain integrity for an identity.
 * Takes into account the upstream (Kurir Leg 2 or Processor) chain hash for cross-chain continuity,
 * and verifies canonical payload hashes if present.
 */
async function validateChain(sequelize, idIdentity) {
    const blocks = await sequelize.query(
        `SELECT IdBlock, KodeBlock, BlockIndex, CurrentHash, PreviousHash, TipeBlock, DataPayload, Nonce, CreatedAt 
         FROM ledger_retailer 
         WHERE IdIdentity = :idIdentity 
         ORDER BY BlockIndex ASC`,
        { type: sequelize.QueryTypes.SELECT, replacements: { idIdentity } }
    );

    if (blocks.length === 0) {
        return { valid: false, message: 'No blocks found', totalBlocks: 0 };
    }

    const [identity] = await sequelize.query(
        `SELECT KurirLastBlockHash, ProcessorLastBlockHash FROM blockchainidentity WHERE IdIdentity = :idIdentity LIMIT 1`,
        { type: sequelize.QueryTypes.SELECT, replacements: { idIdentity } }
    );

    const upstreamHash = identity?.KurirLastBlockHash || identity?.ProcessorLastBlockHash || null;
    let expectedPrevHash = upstreamHash || GENESIS_PREV_HASH;

    for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i];
        if (block.PreviousHash !== expectedPrevHash) {
            return {
                valid: false,
                message: `Chain broken at block ${i}: Previous hash mismatch.`,
                blockIndex: i,
                totalBlocks: blocks.length,
                upstreamLinked: !!upstreamHash
            };
        }

        let parsedPayload = block.DataPayload;
        if (typeof parsedPayload === 'string') {
            try { parsedPayload = JSON.parse(parsedPayload); } catch (e) { /* noop */ }
        }
        if (parsedPayload && typeof parsedPayload === 'object' && parsedPayload._meta && parsedPayload._meta.payloadHash) {
            const { _meta, _evm, ...corePayload } = parsedPayload;
            const recomputedPayloadHash = hashPayload(corePayload);
            if (recomputedPayloadHash !== _meta.payloadHash) {
                return {
                    valid: false,
                    message: `Data tampering detected at block ${i} (${block.KodeBlock}): Payload hash mismatch.`,
                    blockIndex: i,
                    totalBlocks: blocks.length
                };
            }
            const canonicalPayloadStr = canonicalStringify({ ...corePayload, _meta });
            const legacyPayloadStr = JSON.stringify({ ...corePayload, _meta });
            const recomputedBlockHash = generateHash(
                block.BlockIndex,
                block.PreviousHash,
                block.TipeBlock,
                canonicalPayloadStr,
                _meta.timestamp,
                _meta.nonce ?? block.Nonce ?? 0
            );
            const legacyBlockHash = generateHash(
                block.BlockIndex,
                block.PreviousHash,
                block.TipeBlock,
                legacyPayloadStr,
                _meta.timestamp,
                _meta.nonce ?? block.Nonce ?? 0
            );
            if (recomputedBlockHash !== block.CurrentHash && legacyBlockHash !== block.CurrentHash) {
                return {
                    valid: false,
                    message: `Block hash tampering detected at block ${i} (${block.KodeBlock}).`,
                    blockIndex: i,
                    totalBlocks: blocks.length
                };
            }
        }

        expectedPrevHash = block.CurrentHash;
    }

    return {
        valid: true,
        message: 'Chain integrity & payload hashes verified ✓',
        totalBlocks: blocks.length,
        upstreamLinked: !!upstreamHash,
        upstreamHash
    };
}

/**
 * Get full traceability data for an order
 */
async function getTraceabilityData(sequelize, idIdentity) {
    const [identity] = await sequelize.query(
        `SELECT bi.*, o.KodeOrder, o.NamaProcessor, o.NamaProduk, o.TanggalOrder
         FROM blockchainidentity bi 
         LEFT JOIN orders o ON bi.IdOrder = o.IdOrder 
         WHERE bi.IdIdentity = :idIdentity`,
        { type: sequelize.QueryTypes.SELECT, replacements: { idIdentity } }
    );

    if (!identity) return null;

    const blocks = await sequelize.query(
        `SELECT KodeBlock, BlockIndex, TipeBlock, PreviousHash, CurrentHash, DataPayload, StatusBlock, CreatedAt 
         FROM ledger_retailer 
         WHERE IdIdentity = :idIdentity 
         ORDER BY BlockIndex ASC`,
        { type: sequelize.QueryTypes.SELECT, replacements: { idIdentity } }
    );

    const validation = await validateChain(sequelize, idIdentity);

    const timeline = blocks.map(b => {
        let payload = b.DataPayload;
        if (typeof payload === 'string') {
            try { payload = JSON.parse(payload); } catch (e) { /* noop */ }
        }
        return {
            index: b.BlockIndex,
            type: b.TipeBlock,
            hash: b.CurrentHash.substring(0, 16),
            timestamp: b.CreatedAt,
            summary: getBlockSummary(b.TipeBlock, payload)
        };
    });

    return {
        chain: {
            kodeIdentity: identity.KodeIdentity,
            kodeOrder: identity.KodeOrder,
            namaProcessor: identity.NamaProcessor,
            namaProduk: identity.NamaProduk,
            statusChain: identity.StatusChain,
            totalBlocks: identity.TotalBlocks,
            createdAt: identity.CreatedAt,
            completedAt: identity.CompletedAt,
            kurirLink: {
                kodePengirimanKurir: identity.KodePengirimanKurir,
                kodeProcessor: identity.KodeProcessor,
                kurirLastBlockHash: identity.KurirLastBlockHash
            }
        },
        blocks,
        timeline,
        validation,
        nodeType: 'NODE_RETAILER',
        nodeDescription: 'Retailer (Final Node in Supply Chain)'
    };
}

function getBlockSummary(tipeBlock, payload) {
    switch (tipeBlock) {
        case 'RECEIVE_FROM_COURIER':
        case 'RECEIVE_FROM_PROCESSOR':
            return `Diterima dari kurir (asal: ${payload.nama_processor || '?'}): ${payload.jumlah_diterima || '?'} unit`;
        case 'NOTA_PENERIMAAN':
            return `Nota penerimaan: ${payload.jumlah_diterima || '?'} diterima, ${payload.jumlah_rusak || 0} rusak`;
        case 'STOCK_IN':
            return `Stok masuk: ${payload.jumlah_masuk || '?'} ${payload.satuan || ''} ${payload.nama_produk || ''}`;
        case 'SALE_RECORDED':
            return `Penjualan: ${payload.total_item || '?'} item, Rp ${Number(payload.total_harga || 0).toLocaleString('id-ID')}`;
        case 'STOCK_OUT':
            return `Stok keluar: pengurangan stok gudang`;
        default:
            return tipeBlock;
    }
}

async function getEvmStatus() {
    if (!web3Client) return { connected: false, mode: 'OFFCHAIN_ONLY' };
    return await web3Client.getEVMStatus();
}

module.exports = {
    generateHash,
    createBlock,
    createReceiveFromCourierBlock,
    createNotaPenerimaanBlock,
    createStockInBlock,
    createSaleRecordedBlock,
    validateChain,
    getTraceabilityData,
    getEvmStatus,
    GENESIS_PREV_HASH
};
