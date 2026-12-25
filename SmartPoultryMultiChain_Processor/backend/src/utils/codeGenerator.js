/**
 * Code Generator Utility
 * Generates unique codes for all entities using codecounter table
 * Pattern: PREFIX-{9 digit padded counter}
 * Total length: 13 characters (3 prefix + 1 dash + 9 digits)
 * 
 * Consistent with the Farm (Peternakan) website pattern.
 */

const CODE_CONFIG = {
    Processor: { prefix: 'PRC', table: 'processor', column: 'KodeProcessor' },
    User: { prefix: 'USR', table: 'users', column: 'KodeUser' },
    Karyawan: { prefix: 'KRY', table: 'karyawan', column: 'KodeKaryawan' },
    Order: { prefix: 'ORD', table: 'orders', column: 'KodeOrder' },
    NotaPenerimaan: { prefix: 'NTP', table: 'nota_penerimaan', column: 'KodeNotaPenerimaan' },
    TugasProduksi: { prefix: 'TGS', table: 'tugas_produksi', column: 'KodeTugas' },
    Produksi: { prefix: 'PRD', table: 'produksi', column: 'KodeProduksi' },
    LaporanMasalah: { prefix: 'LPM', table: 'laporan_masalah', column: 'KodeLaporan' },
    SertifikatHalal: { prefix: 'SHC', table: 'sertifikat_halal', column: 'KodeSertifikat' },
    QualityControl: { prefix: 'QCK', table: 'quality_control', column: 'KodeQC' },
    Pengiriman: { prefix: 'PKR', table: 'pengiriman', column: 'KodePengiriman' },
    NotaPengiriman: { prefix: 'NTA', table: 'nota_pengiriman', column: 'KodeNota' },
    BlockchainIdentity: { prefix: 'BCI', table: 'blockchainidentity', column: 'KodeIdentity' },
    LedgerProcessor: { prefix: 'BLK', table: 'ledger_processor', column: 'KodeBlock' },
};

async function generateCode(sequelize, entityName, transaction) {
    const config = CODE_CONFIG[entityName];
    if (!config) {
        throw new Error(`Unknown entity: ${entityName}`);
    }

    const run = async (t) => {
        await sequelize.query(
            `INSERT INTO codecounter (EntityName, LastCounter) VALUES (:entityName, 0)
             ON DUPLICATE KEY UPDATE EntityName = EntityName`,
            { replacements: { entityName }, transaction: t }
        );

        const results = await sequelize.query(
            `SELECT LastCounter FROM codecounter WHERE EntityName = :entityName FOR UPDATE`,
            { replacements: { entityName }, type: sequelize.QueryTypes.SELECT, transaction: t }
        );

        const row = results[0];
        if (!row || row.LastCounter === undefined) {
            throw new Error(`CodeCounter not found for entity: ${entityName}`);
        }

        let maxExisting = 0;
        if (config.table && config.column) {
            try {
                const startPos = config.prefix.length + 2;
                const [maxRow] = await sequelize.query(
                    `SELECT COALESCE(MAX(CAST(SUBSTRING(\`${config.column}\`, ${startPos}) AS UNSIGNED)), 0) AS maxNum
                     FROM \`${config.table}\`
                     WHERE \`${config.column}\` LIKE :prefixPattern`,
                    {
                        replacements: { prefixPattern: `${config.prefix}-%` },
                        type: sequelize.QueryTypes.SELECT,
                        transaction: t
                    }
                );
                if (maxRow && maxRow.maxNum) {
                    maxExisting = Number(maxRow.maxNum) || 0;
                }
            } catch (_) {
                // Non-fatal fallback to LastCounter
            }
        }

        const counter = Math.max(Number(row.LastCounter) || 0, maxExisting) + 1;
        await sequelize.query(
            `UPDATE codecounter SET LastCounter = :counter WHERE EntityName = :entityName`,
            { replacements: { counter, entityName }, transaction: t }
        );

        return `${config.prefix}-${String(counter).padStart(9, '0')}`;
    };

    if (transaction) {
        return run(transaction);
    }
    return sequelize.transaction(run);
}

const generateKodeProcessor = (seq, t) => generateCode(seq, 'Processor', t);
const generateKodeUser = (seq, t) => generateCode(seq, 'User', t);
const generateKodeKaryawan = (seq, t) => generateCode(seq, 'Karyawan', t);
const generateKodeOrder = (seq, t) => generateCode(seq, 'Order', t);
const generateKodeNotaPenerimaan = (seq, t) => generateCode(seq, 'NotaPenerimaan', t);
const generateKodeTugas = (seq, t) => generateCode(seq, 'TugasProduksi', t);
const generateKodeProduksi = (seq, t) => generateCode(seq, 'Produksi', t);
const generateKodeLaporan = (seq, t) => generateCode(seq, 'LaporanMasalah', t);
const generateKodeSertifikat = (seq, t) => generateCode(seq, 'SertifikatHalal', t);
const generateKodeQC = (seq, t) => generateCode(seq, 'QualityControl', t);
const generateKodePengiriman = (seq, t) => generateCode(seq, 'Pengiriman', t);
const generateKodeNota = (seq, t) => generateCode(seq, 'NotaPengiriman', t);
const generateKodeIdentity = (seq, t) => generateCode(seq, 'BlockchainIdentity', t);
const generateKodeBlock = (seq, t) => generateCode(seq, 'LedgerProcessor', t);

module.exports = {
    CODE_CONFIG,
    generateCode,
    generateKodeProcessor,
    generateKodeUser,
    generateKodeKaryawan,
    generateKodeOrder,
    generateKodeNotaPenerimaan,
    generateKodeTugas,
    generateKodeProduksi,
    generateKodeLaporan,
    generateKodeSertifikat,
    generateKodeQC,
    generateKodePengiriman,
    generateKodeNota,
    generateKodeIdentity,
    generateKodeBlock,
};
