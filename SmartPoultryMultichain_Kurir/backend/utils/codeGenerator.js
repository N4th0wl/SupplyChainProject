/**
 * Code Generator Utility
 * Generates unique codes for all entities using codecounter table
 * Pattern: PREFIX-{9 digit padded counter}
 */

const CODE_CONFIG = {
    Kurir: { prefix: 'KUR', table: 'kurir', column: 'KodeKurir' },
    Pengiriman: { prefix: 'PKR', table: 'pengiriman', column: 'KodePengiriman' },
    BuktiTandaTerima: { prefix: 'BTT', table: 'buktitandaterima', column: 'KodeBukti' },
    NotaPengirimanKurir: { prefix: 'NPK', table: 'notapengirimankurir', column: 'KodeNota' }
};

/**
 * Generate the next unique code for an entity.
 * Atomically increments the counter in codecounter table and self-heals if out of sync.
 * @param {object} sequelize - Sequelize instance
 * @param {string} entityName - Entity name (must match codecounter.EntityName)
 * @param {object} [transaction] - Optional Sequelize transaction
 * @returns {Promise<string>} The generated code (e.g., 'KUR-000000001')
 */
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

        const [row] = await sequelize.query(
            `SELECT LastCounter FROM codecounter WHERE EntityName = :entityName FOR UPDATE`,
            { replacements: { entityName }, type: sequelize.QueryTypes.SELECT, transaction: t }
        );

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

const generateKodeKurir = (seq, t) => generateCode(seq, 'Kurir', t);
const generateKodePengiriman = (seq, t) => generateCode(seq, 'Pengiriman', t);
const generateKodeBukti = (seq, t) => generateCode(seq, 'BuktiTandaTerima', t);
const generateKodeNota = (seq, t) => generateCode(seq, 'NotaPengirimanKurir', t);

module.exports = {
    CODE_CONFIG,
    generateCode,
    generateKodeKurir,
    generateKodePengiriman,
    generateKodeBukti,
    generateKodeNota
};
