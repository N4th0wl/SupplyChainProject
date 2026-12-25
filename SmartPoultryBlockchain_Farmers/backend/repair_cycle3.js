/**
 * DB REPAIR SCRIPT — Fix Cycle 3 orphaned PANEN block
 *
 * Problem:
 *   Peternakan Cycle 3 has a PANEN block at BlockIndex=5 that was appended
 *   AFTER the TRANSFER_PROCESSOR block at idx=4. This orphaned block made
 *   the LatestBlockHash (e619ea6...) different from the hash stored in
 *   Kurir PKR-000000001's UpstreamChainHash (21a11c3a...).
 *
 * Fix:
 *   1. Delete the orphaned PANEN block (idx=5) from ledger_peternakan
 *   2. Restore BlockchainIdentity.LatestBlockHash to the TRANSFER_PROCESSOR
 *      block's CurrentHash (21a11c3a...) — which matches Kurir's stored link
 *   3. Restore BlockchainIdentity.StatusChain to 'TRANSFERRED'
 *   4. Restore BlockchainIdentity.TotalBlocks to 5 (idx 0-4)
 *
 * After this fix:
 *   Peternakan Cycle 3: GENESIS→KANDANG_AKTIF→DOC_MASUK→PANEN→TRANSFER_PROCESSOR
 *   Kurir PKR-000000001 genesis PreviousHash = TRANSFER_PROCESSOR hash ✅
 */

const { Sequelize } = require('sequelize');
require('dotenv').config();

async function main() {
    const petDb = new Sequelize('smartpoultry_peternakan', 'root', '', {
        host: 'localhost', dialect: 'mysql', logging: console.log
    });

    try {
        console.log('=== Starting DB repair for Cycle 3 ===\n');

        // 1. Show current state
        const current = await petDb.query(
            `SELECT BlockIndex, TipeBlock, PreviousHash, CurrentHash FROM ledger_peternakan
             WHERE KodeCycle = 3 ORDER BY BlockIndex`,
            { type: Sequelize.QueryTypes.SELECT }
        );
        console.log('Current blocks in Cycle 3:');
        for (const b of current) {
            console.log(`  [${b.BlockIndex}] ${b.TipeBlock} | hash: ${b.CurrentHash.substr(0,16)}...`);
        }

        const [identity] = await petDb.query(
            `SELECT KodeCycle, StatusChain, LatestBlockHash, TotalBlocks FROM BlockchainIdentity WHERE KodeCycle = 3`,
            { type: Sequelize.QueryTypes.SELECT }
        );
        console.log('\nCurrent BlockchainIdentity for Cycle 3:');
        console.log('  StatusChain:', identity.StatusChain);
        console.log('  TotalBlocks:', identity.TotalBlocks);
        console.log('  LatestBlockHash:', identity.LatestBlockHash);

        // Verify the orphaned block exists
        const orphan = current.find(b => b.BlockIndex === 5 && b.TipeBlock === 'PANEN');
        const transferBlock = current.find(b => b.BlockIndex === 4 && b.TipeBlock === 'TRANSFER_PROCESSOR');

        if (!orphan) {
            console.log('\n✅ No orphaned PANEN block at idx=5 found. Cycle 3 may already be fixed.');
            return;
        }

        if (!transferBlock) {
            console.error('\n❌ TRANSFER_PROCESSOR block at idx=4 not found! Cannot safely repair.');
            return;
        }

        console.log('\n⚠️  Found orphaned PANEN block at idx=5 (appended after TRANSFER_PROCESSOR)');
        console.log('   TRANSFER_PROCESSOR hash (correct):', transferBlock.CurrentHash);
        console.log('   Orphaned PANEN hash (to remove):', orphan.CurrentHash);

        const answer = process.argv[2];
        if (answer !== '--confirm') {
            console.log('\nRun with --confirm to execute the repair:');
            console.log('  node repair_cycle3.js --confirm');
            return;
        }

        // 2. Delete the orphaned PANEN block
        await petDb.query(
            `DELETE FROM ledger_peternakan WHERE KodeCycle = 3 AND BlockIndex = 5 AND TipeBlock = 'PANEN'`,
            { type: Sequelize.QueryTypes.DELETE }
        );
        console.log('\n✅ Deleted orphaned PANEN block at idx=5');

        // 3. Restore BlockchainIdentity
        await petDb.query(
            `UPDATE BlockchainIdentity
             SET LatestBlockHash = :latestHash,
                 StatusChain = 'TRANSFERRED',
                 TotalBlocks = 5,
                 CompletedAt = NULL
             WHERE KodeCycle = 3`,
            {
                type: Sequelize.QueryTypes.UPDATE,
                replacements: { latestHash: transferBlock.CurrentHash }
            }
        );
        console.log('✅ Restored BlockchainIdentity for Cycle 3:');
        console.log('   StatusChain: TRANSFERRED');
        console.log('   TotalBlocks: 5');
        console.log('   LatestBlockHash:', transferBlock.CurrentHash);

        // 4. Verify repair
        const repaired = await petDb.query(
            `SELECT BlockIndex, TipeBlock, CurrentHash FROM ledger_peternakan
             WHERE KodeCycle = 3 ORDER BY BlockIndex`,
            { type: Sequelize.QueryTypes.SELECT }
        );
        const repairedIdentity = await petDb.query(
            `SELECT StatusChain, TotalBlocks, LatestBlockHash FROM BlockchainIdentity WHERE KodeCycle = 3`,
            { type: Sequelize.QueryTypes.SELECT }
        );
        
        console.log('\n=== Repaired state ===');
        for (const b of repaired) {
            console.log(`  [${b.BlockIndex}] ${b.TipeBlock} | hash: ${b.CurrentHash.substr(0,16)}...`);
        }
        const ri = repairedIdentity[0];
        console.log('\nBlockchainIdentity:');
        console.log('  StatusChain:', ri.StatusChain);
        console.log('  TotalBlocks:', ri.TotalBlocks);
        console.log('  LatestBlockHash:', ri.LatestBlockHash);

        // 5. Check against Kurir
        const kurirDb = new Sequelize(
            process.env.KURIR_DB_NAME || 'smartpoultry_kurir',
            process.env.KURIR_DB_USER || 'root',
            process.env.KURIR_DB_PASSWORD || '',
            { host: process.env.KURIR_DB_HOST || 'localhost', dialect: 'mysql', logging: false }
        );
        const [kurirIdentity] = await kurirDb.query(
            `SELECT KodePengiriman, UpstreamChainHash FROM BlockchainIdentity WHERE UpstreamCycleId = 3`,
            { type: Sequelize.QueryTypes.SELECT }
        );
        if (kurirIdentity) {
            const match = kurirIdentity.UpstreamChainHash === transferBlock.CurrentHash;
            console.log(`\n=== Cross-chain check ===`);
            console.log(`Kurir ${kurirIdentity.KodePengiriman} UpstreamChainHash: ${kurirIdentity.UpstreamChainHash.substr(0,16)}...`);
            console.log(`Peternakan Cycle 3 LatestBlockHash:                   ${transferBlock.CurrentHash.substr(0,16)}...`);
            console.log(`Match: ${match ? '✅ YES — chain is now properly linked!' : '❌ NO — still mismatched'}`);
        }
    } catch (e) {
        console.error('Repair failed:', e);
    } finally {
        await petDb.close();
    }
}

main().catch(console.error);
