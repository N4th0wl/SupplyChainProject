const { sequelize, BlockchainIdentity, Peternakan, Cycle, LedgerPeternakan, Kandang, DOC } = require('./models');

async function testOverview() {
    try {
        console.log('Fetching all Peternakan chains with association...');
        const allPeternakanChains = await BlockchainIdentity.findAll({
            include: [
                { model: Peternakan },
                { model: Cycle }
            ],
            order: [['CreatedAt', 'DESC']]
        });

        console.log(`Successfully fetched: ${allPeternakanChains.length} chains.`);
        
        for (const chain of allPeternakanChains) {
            console.log(`Chain: ${chain.KodeIdentity}, Peternakan exists: ${!!chain.Peternakan}, Cycle exists: ${!!chain.Cycle}`);
        }
    } catch (error) {
        console.error('Error fetching overview:', error);
    } finally {
        await sequelize.close();
    }
}

testOverview();
