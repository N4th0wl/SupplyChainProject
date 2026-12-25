// ============================================================================
// BLOCKCHAIN HELPER — Processor Node (Hybrid Off-Chain + EVM On-Chain)
// ============================================================================

const crypto = require('crypto');
const path = require('path');
const { Sequelize } = require('sequelize');

let web3Client = null;
try {
    web3Client = require(path.resolve(__dirname, '../../../../blockchain/client/web3Client'));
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

/**
 * Get the previous hash and next block index for an identity chain
 */
async function getLastBlockInfo(sequelize, idIdentity, transaction = null) {
    const opts = { type: Sequelize.QueryTypes.SELECT };
    if (transaction) opts.transaction = transaction;

    const lockClause = transaction ? ' FOR UPDATE' : '';
    const [lastBlock] = await sequelize.query(
        `SELECT BlockIndex, CurrentHash FROM ledger_processor WHERE IdIdentity = :idIdentity ORDER BY BlockIndex DESC LIMIT 1${lockClause}`,
        { ...opts, replacements: { idIdentity } }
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
                `UPDATE ledger_processor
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
                `UPDATE ledger_processor SET EvmStatus = 'OFFCHAIN_FALLBACK' WHERE KodeBlock = :kodeBlock`,
                { replacements: { kodeBlock: params.kodeBlock } }
            );
        }
        return evmAnchor;
    } catch (_) {
        return { onChain: false };
    }
}

/**
 * Core function: Create a new block in ledger_processor + anchor on EVM Smart Contract
 */
async function createBlock(sequelize, { idIdentity, idProcessor = null, idOrder = null, idProduksi = null, tipeBlock, dataPayload, kodeBlock, previousHashOverride = null, statusChain = 'ACTIVE', transaction = null }) {
    const { previousHash: lastPrevHash, nextIndex } = await getLastBlockInfo(sequelize, idIdentity, transaction);
    const previousHash = previousHashOverride || lastPrevHash;

    const timestamp = new Date().toISOString();
    const nonce = 0;
    const payloadHash = computePayloadHash(dataPayload);
    const currentHash = generateHash(nextIndex, previousHash, tipeBlock, dataPayload, timestamp, nonce);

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

    const [identityRow] = await sequelize.query(
        `SELECT IdProcessor, KodeIdentity, KodeCycleFarm, FarmLastBlockHash FROM blockchainidentity WHERE IdIdentity = :idIdentity`,
        { ...queryOpts, type: Sequelize.QueryTypes.SELECT, replacements: { idIdentity } }
    );

    const resolvedIdProcessor = idProcessor || (identityRow ? identityRow.IdProcessor : null);
    const kodeIdentity = identityRow ? identityRow.KodeIdentity : `CHAIN-PROC-${idIdentity}`;

    await sequelize.query(
        `INSERT INTO ledger_processor 
         (KodeBlock, IdIdentity, IdProcessor, IdOrder, IdProduksi, TipeBlock, BlockIndex, PreviousHash, CurrentHash, DataPayload, PayloadHash, Nonce, EvmStatus, StatusBlock, CreatedAt, ValidatedAt) 
         VALUES (:kodeBlock, :idIdentity, :idProcessor, :idOrder, :idProduksi, :tipeBlock, :blockIndex, :previousHash, :currentHash, :dataPayload, :payloadHash, :nonce, 'PENDING', 'VALIDATED', NOW(), NOW())`,
        {
            ...queryOpts,
            replacements: {
                kodeBlock,
                idIdentity,
                idProcessor: resolvedIdProcessor,
                idOrder,
                idProduksi,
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
         SET GenesisHash = CASE WHEN :blockIndex = 0 THEN :currentHash ELSE GenesisHash END,
             LatestBlockHash = :currentHash,
             TotalBlocks = (SELECT COUNT(*) FROM ledger_processor WHERE IdIdentity = :idIdentity) 
         WHERE IdIdentity = :idIdentity`,
        {
            ...queryOpts,
            replacements: { blockIndex: nextIndex, currentHash, idIdentity }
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
        upstreamChainId: identityRow?.KodeCycleFarm ? `CHAIN-${String(identityRow.KodeCycleFarm).padStart(6, '0')}` : '',
        upstreamChainHash: nextIndex === 0 ? (previousHashOverride || identityRow?.FarmLastBlockHash || '') : '',
        nodeType: 'NODE_PROCESSOR',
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

/**
 * 1. RECEIVE_FROM_FARM Block (Genesis for Processor chain)
 */
async function createReceiveFromFarmBlock(sequelize, {
    idIdentity, idOrder, kodeBlock, kodeOrder, kodePeternakan, namaPeternakan,
    jenisAyam, jumlahDiterima, satuan, tanggalDiterima, kondisiTerima,
    penerimaOrder, farmLastBlockHash, kodeCycleFarm, transaction = null
}) {
    const prevHash = farmLastBlockHash || GENESIS_PREV_HASH;

    const block = await createBlock(sequelize, {
        idIdentity,
        idOrder,
        idProduksi: null,
        tipeBlock: 'RECEIVE_FROM_FARM',
        kodeBlock,
        previousHashOverride: prevHash,
        dataPayload: {
            event: 'RECEIVE_FROM_FARM',
            node: 'NODE_PROCESSOR',
            upstream_node: 'NODE_PETERNAKAN',
            kode_order: kodeOrder,
            kode_peternakan: kodePeternakan || null,
            kode_cycle_farm: kodeCycleFarm || null,
            farm_last_block_hash: farmLastBlockHash || null,
            nama_peternakan: namaPeternakan,
            jenis_ayam: jenisAyam,
            jumlah_diterima: jumlahDiterima,
            satuan: satuan,
            tanggal_diterima: tanggalDiterima,
            kondisi_terima: kondisiTerima || 'Baik',
            penerima_order: penerimaOrder
        },
        transaction
    });

    const updateOpts = {};
    if (transaction) updateOpts.transaction = transaction;
    await sequelize.query(
        `UPDATE blockchainidentity SET GenesisHash = :genesisHash, LatestBlockHash = :genesisHash WHERE IdIdentity = :idIdentity`,
        { ...updateOpts, replacements: { genesisHash: block.currentHash, idIdentity } }
    );

    return block;
}

/**
 * 2. NOTA_PENERIMAAN Block
 */
async function createNotaPenerimaanBlock(sequelize, {
    idIdentity, idOrder, kodeBlock, kodeNotaPenerimaan, kodeNotaPengirimanFarm,
    kodeCycleFarm, tanggalPenerimaan, namaPengirim, namaPenerima,
    jumlahDikirim, jumlahDiterima, jumlahRusak, kondisiAyam, suhuSaatTerima, transaction = null
}) {
    return await createBlock(sequelize, {
        idIdentity,
        idOrder,
        tipeBlock: 'NOTA_PENERIMAAN',
        kodeBlock,
        dataPayload: {
            event: 'NOTA_PENERIMAAN',
            node: 'NODE_PROCESSOR',
            kode_nota_penerimaan: kodeNotaPenerimaan,
            kode_nota_pengiriman_farm: kodeNotaPengirimanFarm || null,
            kode_cycle_farm: kodeCycleFarm || null,
            tanggal_penerimaan: tanggalPenerimaan,
            nama_pengirim: namaPengirim || null,
            nama_penerima: namaPenerima,
            jumlah_dikirim: jumlahDikirim || null,
            jumlah_diterima: jumlahDiterima,
            jumlah_rusak: jumlahRusak || 0,
            selisih: (jumlahDikirim || jumlahDiterima) - jumlahDiterima,
            kondisi_ayam: kondisiAyam,
            suhu_saat_terima: suhuSaatTerima || null
        },
        transaction
    });
}

/**
 * 3. PROCESSING Block
 */
async function createProcessingBlock(sequelize, {
    idIdentity, idOrder, idProduksi, kodeBlock, kodeProduksi, tanggalProduksi,
    jenisAyam, jumlahInput, jumlahOutput, beratTotal, varian, sertifikatHalal, transaction = null
}) {
    const susut = jumlahInput - jumlahOutput;
    const yieldRate = jumlahInput > 0 ? parseFloat(((jumlahOutput / jumlahInput) * 100).toFixed(2)) : 0;

    return await createBlock(sequelize, {
        idIdentity,
        idOrder,
        idProduksi,
        tipeBlock: 'PROCESSING',
        kodeBlock,
        dataPayload: {
            event: 'PROCESSING',
            node: 'NODE_PROCESSOR',
            kode_produksi: kodeProduksi,
            tanggal_produksi: tanggalProduksi,
            jenis_ayam: jenisAyam,
            jumlah_input: jumlahInput,
            jumlah_output: jumlahOutput,
            susut_ekor: susut,
            yield_rate_percent: yieldRate,
            berat_total_kg: beratTotal,
            varian: varian || null,
            sertifikat_halal: sertifikatHalal
        },
        transaction
    });
}

/**
 * 4. HALAL_CHECK Block
 */
async function createHalalCheckBlock(sequelize, {
    idIdentity, idOrder, idProduksi, kodeBlock, kodeSertifikat, kodeProduksi,
    nomorSertifikat, lembagaPenerbit, tanggalTerbit, tanggalExpired,
    statusHalal, metodePenyembelihan, hasilVerifikasi, tanggalPengecekan, transaction = null
}) {
    return await createBlock(sequelize, {
        idIdentity,
        idOrder,
        idProduksi,
        tipeBlock: 'HALAL_CHECK',
        kodeBlock,
        dataPayload: {
            event: 'HALAL_CHECK',
            node: 'NODE_PROCESSOR',
            kode_sertifikat: kodeSertifikat,
            kode_produksi: kodeProduksi,
            nomor_sertifikat: nomorSertifikat,
            lembaga_penerbit: lembagaPenerbit,
            tanggal_terbit: tanggalTerbit,
            tanggal_expired: tanggalExpired,
            tanggal_pengecekan: tanggalPengecekan || null,
            status_halal: statusHalal,
            metode_penyembelihan: metodePenyembelihan,
            hasil_verifikasi: hasilVerifikasi
        },
        transaction
    });
}

/**
 * 5. QUALITY_CHECK Block
 */
async function createQualityCheckBlock(sequelize, {
    idIdentity, idOrder, idProduksi, kodeBlock, kodeQC, kodeProduksi,
    hasilQC, suhu, kelembaban, warnaAyam, bauAyam, teksturAyam,
    jumlahSampel, jumlahLulus, jumlahGagal, tanggalQC, transaction = null
}) {
    const passRate = jumlahSampel > 0 ? parseFloat(((jumlahLulus / jumlahSampel) * 100).toFixed(2)) : 100;

    return await createBlock(sequelize, {
        idIdentity,
        idOrder,
        idProduksi,
        tipeBlock: 'QUALITY_CHECK',
        kodeBlock,
        dataPayload: {
            event: 'QUALITY_CHECK',
            node: 'NODE_PROCESSOR',
            kode_qc: kodeQC,
            kode_produksi: kodeProduksi,
            hasil_qc: hasilQC,
            suhu_c: suhu,
            kelembaban_percent: kelembaban,
            warna_ayam: warnaAyam,
            bau_ayam: bauAyam,
            tekstur_ayam: teksturAyam,
            jumlah_sampel: jumlahSampel,
            jumlah_lulus: jumlahLulus,
            jumlah_gagal: jumlahGagal,
            pass_rate_percent: passRate,
            tanggal_qc: tanggalQC
        },
        transaction
    });
}

/**
 * 6. LAPORAN_MASALAH Block
 */
async function createLaporanMasalahBlock(sequelize, {
    idIdentity, idOrder, idProduksi, kodeBlock, kodeLaporan, kodeProduksi,
    jenisMasalah, tingkat, deskripsiMasalah, tindakanKorektif, tanggalLaporan, transaction = null
}) {
    return await createBlock(sequelize, {
        idIdentity,
        idOrder,
        idProduksi,
        tipeBlock: 'LAPORAN_MASALAH',
        kodeBlock,
        dataPayload: {
            event: 'LAPORAN_MASALAH',
            node: 'NODE_PROCESSOR',
            kode_laporan: kodeLaporan,
            kode_produksi: kodeProduksi,
            jenis_masalah: jenisMasalah,
            tingkat: tingkat,
            deskripsi: deskripsiMasalah,
            tindakan_korektif: tindakanKorektif || null,
            tanggal_laporan: tanggalLaporan
        },
        transaction
    });
}

/**
 * 7. TRANSFER_TO_RETAIL Block
 */
async function createTransferToRetailBlock(sequelize, {
    idIdentity, idOrder, idProduksi, kodeBlock, kodePengiriman, kodeProduksi,
    tujuanPengiriman, namaPenerima, jumlahKirim, beratKirim,
    metodePengiriman, tanggalKirim, transaction = null
}) {
    const queryOpts = { type: Sequelize.QueryTypes.SELECT };
    if (transaction) queryOpts.transaction = transaction;

    const [identity] = await sequelize.query(
        `SELECT KodeIdentity, GenesisHash, LatestBlockHash, TotalBlocks, KodeCycleFarm, FarmLastBlockHash FROM blockchainidentity WHERE IdIdentity = :idIdentity`,
        { ...queryOpts, replacements: { idIdentity } }
    );

    const block = await createBlock(sequelize, {
        idIdentity,
        idOrder,
        idProduksi,
        tipeBlock: 'TRANSFER_TO_RETAIL',
        kodeBlock,
        statusChain: 'TRANSFERRED',
        dataPayload: {
            event: 'TRANSFER_TO_RETAIL',
            node: 'NODE_PROCESSOR',
            downstream_node: 'NODE_RETAILER',
            kode_pengiriman: kodePengiriman,
            kode_produksi: kodeProduksi,
            tujuan_pengiriman: tujuanPengiriman,
            nama_penerima: namaPenerima,
            jumlah_kirim: jumlahKirim,
            berat_kirim_kg: beratKirim,
            metode_pengiriman: metodePengiriman,
            tanggal_kirim: tanggalKirim,
            chain_handoff: identity ? {
                processor_identity: identity.KodeIdentity,
                processor_genesis_hash: identity.GenesisHash,
                processor_last_hash: identity.LatestBlockHash,
                processor_total_blocks: identity.TotalBlocks,
                farm_cycle_link: identity.KodeCycleFarm,
                farm_last_hash: identity.FarmLastBlockHash
            } : null
        },
        transaction
    });

    const updateOpts = {};
    if (transaction) updateOpts.transaction = transaction;

    await sequelize.query(
        `UPDATE blockchainidentity SET StatusChain = 'TRANSFERRED', CompletedAt = NOW() WHERE IdIdentity = :idIdentity`,
        { ...updateOpts, replacements: { idIdentity } }
    );

    return block;
}

/**
 * Validate entire chain integrity for an identity (supports Farm/Kurir upstream hash link + payload verification + EVM check)
 */
async function validateChain(sequelize, idIdentity) {
    const [identity] = await sequelize.query(
        `SELECT KodeIdentity, FarmLastBlockHash FROM blockchainidentity WHERE IdIdentity = :idIdentity`,
        { type: Sequelize.QueryTypes.SELECT, replacements: { idIdentity } }
    );

    const blocks = await sequelize.query(
        `SELECT IdBlock, KodeBlock, BlockIndex, TipeBlock, PreviousHash, CurrentHash, DataPayload, Nonce, CreatedAt, StatusBlock 
         FROM ledger_processor 
         WHERE IdIdentity = :idIdentity 
         ORDER BY BlockIndex ASC`,
        { type: Sequelize.QueryTypes.SELECT, replacements: { idIdentity } }
    );

    if (blocks.length === 0) {
        return { valid: false, message: 'Tidak ada block ditemukan untuk chain ini', totalBlocks: 0 };
    }

    let expectedPrevHash = (identity && identity.FarmLastBlockHash) ? identity.FarmLastBlockHash : GENESIS_PREV_HASH;

    for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i];

        if (block.PreviousHash !== expectedPrevHash) {
            return {
                valid: false,
                message: `Chain broken pada block ${i} (${block.KodeBlock}): PreviousHash tidak cocok. Expected ${expectedPrevHash.substring(0, 16)}..., got ${block.PreviousHash.substring(0, 16)}...`,
                brokenAtIndex: i,
                brokenBlock: block.KodeBlock,
                totalBlocks: blocks.length
            };
        }

        let payloadObj = block.DataPayload;
        if (typeof payloadObj === 'string') {
            try { payloadObj = JSON.parse(payloadObj); } catch (e) { payloadObj = null; }
        }
        if (payloadObj && payloadObj._meta && payloadObj._meta.payloadHash) {
            const actualPayloadHash = computePayloadHash(payloadObj);
            if (actualPayloadHash !== payloadObj._meta.payloadHash) {
                return {
                    valid: false,
                    message: `Data tampering terdeteksi pada block ${i} (${block.KodeBlock}): DataPayload telah diubah!`,
                    brokenAtIndex: i,
                    brokenBlock: block.KodeBlock,
                    totalBlocks: blocks.length
                };
            }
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
                    message: `Hash tampering terdeteksi pada block ${i} (${block.KodeBlock}): CurrentHash tidak sesuai dengan isi block!`,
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
        message: 'Chain integrity terverifikasi — semua block autentik dan tidak berubah.',
        totalBlocks: blocks.length,
        genesisHash: blocks[0].CurrentHash,
        latestHash: blocks[blocks.length - 1].CurrentHash,
        upstreamLinked: !!(identity && identity.FarmLastBlockHash),
        upstreamHash: identity?.FarmLastBlockHash || null,
        evmVerification
    };
}

function buildBlockSummary(tipeBlock, payload) {
    if (!payload || typeof payload !== 'object') return tipeBlock;
    switch (tipeBlock) {
        case 'RECEIVE_FROM_FARM':
            return `Terima ayam dari ${payload.nama_peternakan || 'Peternakan'}: ${payload.jumlah_diterima || '?'} ${payload.satuan || 'ekor'}`;
        case 'NOTA_PENERIMAAN':
            return `Nota Penerimaan ${payload.kode_nota_penerimaan}: ${payload.jumlah_diterima} diterima (${payload.kondisi_ayam || 'BAIK'})`;
        case 'PROCESSING':
            return `Produksi ${payload.kode_produksi}: Input ${payload.jumlah_input} → Output ${payload.jumlah_output} (${payload.berat_total_kg} kg)`;
        case 'HALAL_CHECK':
            return `Sertifikat Halal ${payload.nomor_sertifikat}: ${payload.status_halal} (${payload.metode_penyembelihan || '-'})`;
        case 'QUALITY_CHECK':
            return `QC ${payload.kode_qc}: ${payload.hasil_qc} (Suhu: ${payload.suhu_c}°C, Lulus: ${payload.pass_rate_percent}%)`;
        case 'LAPORAN_MASALAH':
            return `Laporan Masalah ${payload.kode_laporan}: ${payload.jenis_masalah} (${payload.tingkat})`;
        case 'TRANSFER_TO_RETAIL':
            return `Kirim ke Retailer (${payload.nama_penerima}): ${payload.jumlah_kirim} ekor / ${payload.berat_kirim_kg} kg`;
        default:
            return tipeBlock;
    }
}

async function getTraceabilityData(sequelize, idIdentity) {
    const [identity] = await sequelize.query(
        `SELECT bi.*, o.KodeOrder, o.NamaPeternakan, o.AlamatPeternakan, o.JenisAyam, o.JumlahPesanan, o.Satuan, o.StatusOrder
         FROM blockchainidentity bi
         LEFT JOIN orders o ON bi.IdOrder = o.IdOrder
         WHERE bi.IdIdentity = :idIdentity`,
        { type: Sequelize.QueryTypes.SELECT, replacements: { idIdentity } }
    );

    if (!identity) return null;

    const blocks = await sequelize.query(
        `SELECT IdBlock, KodeBlock, BlockIndex, TipeBlock, PreviousHash, CurrentHash, DataPayload, Nonce, StatusBlock, CreatedAt, ValidatedAt
         FROM ledger_processor
         WHERE IdIdentity = :idIdentity
         ORDER BY BlockIndex ASC`,
        { type: Sequelize.QueryTypes.SELECT, replacements: { idIdentity } }
    );

    const parsedBlocks = blocks.map(b => {
        let payload = b.DataPayload;
        if (typeof payload === 'string') {
            try { payload = JSON.parse(payload); } catch (e) { /* keep as string */ }
        }
        return { ...b, DataPayload: payload };
    });

    const validation = await validateChain(sequelize, idIdentity);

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
            idIdentity: identity.IdIdentity,
            kodeIdentity: identity.KodeIdentity,
            idOrder: identity.IdOrder,
            kodeOrder: identity.KodeOrder,
            namaPeternakan: identity.NamaPeternakan,
            alamatPeternakan: identity.AlamatPeternakan,
            jenisAyam: identity.JenisAyam,
            statusChain: identity.StatusChain,
            totalBlocks: identity.TotalBlocks,
            genesisHash: identity.GenesisHash,
            latestBlockHash: identity.LatestBlockHash,
            createdAt: identity.CreatedAt,
            completedAt: identity.CompletedAt,
            farmLink: {
                kodePeternakan: identity.KodePeternakan,
                kodeCycleFarm: identity.KodeCycleFarm,
                farmLastBlockHash: identity.FarmLastBlockHash,
                linked: !!(identity.KodeCycleFarm || identity.FarmLastBlockHash)
            }
        },
        blocks: parsedBlocks,
        validation,
        timeline,
        nodeType: 'NODE_PROCESSOR',
        nodeDescription: 'Processor Node in Supply Chain (Farm → Kurir → Processor → Kurir → Retailer)'
    };
}

module.exports = {
    GENESIS_PREV_HASH,
    generateHash,
    getLastBlockInfo,
    createBlock,
    createReceiveFromFarmBlock,
    createNotaPenerimaanBlock,
    createProcessingBlock,
    createHalalCheckBlock,
    createQualityCheckBlock,
    createLaporanMasalahBlock,
    createTransferToRetailBlock,
    validateChain,
    getTraceabilityData,
    buildBlockSummary,
};
