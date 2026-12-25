/**
 * Code Generator Utility
 * Generates unique codes for all entities using codecounter table
 * Pattern: PREFIX-{9 digit padded counter}
 * Total length: 13 characters (3 prefix + 1 dash + 9 digits)
 * 
 * Consistent with the Farm and Processor website pattern.
 */

const CODE_CONFIG = {
    Retailer: { prefix: 'RTL', table: 'retailer', column: 'KodeRetailer' },
    User: { prefix: 'USR', table: 'users', column: 'KodeUser' },
    Order: { prefix: 'ORD', table: 'orders', column: 'KodeOrder' },
    NotaPenerimaan: { prefix: 'NTP', table: 'nota_penerimaan', column: 'KodeNotaPenerimaan' },
    Gudang: { prefix: 'GDG', table: 'gudang', column: 'KodeGudang' },
    Penjualan: { prefix: 'PJL', table: 'penjualan', column: 'KodePenjualan' },
    BlockchainIdentity: { prefix: 'BCI', table: 'blockchainidentity', column: 'KodeIdentity' },
    LedgerRetailer: { prefix: 'BLK', table: 'ledger_retailer', column: 'KodeBlock' },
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

const generateKodeRetailer = (seq, t) => generateCode(seq, 'Retailer', t);
const generateKodeUser = (seq, t) => generateCode(seq, 'User', t);
const generateKodeOrder = (seq, t) => generateCode(seq, 'Order', t);
const generateKodeNotaPenerimaan = (seq, t) => generateCode(seq, 'NotaPenerimaan', t);
const generateKodeGudang = (seq, t) => generateCode(seq, 'Gudang', t);
const generateKodePenjualan = (seq, t) => generateCode(seq, 'Penjualan', t);
const generateKodeIdentity = (seq, t) => generateCode(seq, 'BlockchainIdentity', t);
const generateKodeBlock = (seq, t) => generateCode(seq, 'LedgerRetailer', t);

module.exports = {
    CODE_CONFIG,
    generateCode,
    generateKodeRetailer,
    generateKodeUser,
    generateKodeOrder,
    generateKodeNotaPenerimaan,
    generateKodeGudang,
    generateKodePenjualan,
    generateKodeIdentity,
    generateKodeBlock,
};
