// Diagnostic: test cross-chain connections and getAllXxxChains() functions
// Run from SmartPoultryBlockchain_Farmers/backend: node check_crosschain.js

require('dotenv').config();
const crossChain = require('./config/crossChainDatabase');

async function main() {
    console.log('=== Cross-Chain Diagnostic ===\n');

    // 1. Test connections
    console.log('--- Testing Connections ---');
    const kurirOk = await crossChain.testKurirConnection();
    const processorOk = await crossChain.testProcessorConnection();
    const retailerOk = await crossChain.testRetailerConnection();
    console.log('Kurir connected:', kurirOk);
    console.log('Processor connected:', processorOk);
    console.log('Retailer connected:', retailerOk);
    console.log('');

    // 2. getAllKurirChains
    if (kurirOk) {
        console.log('--- Kurir Chains ---');
        try {
            const kurir = await crossChain.getAllKurirChains();
            console.log('Count:', kurir.length);
            if (kurir.length > 0) console.log('First chain:', JSON.stringify(kurir[0], null, 2));
        } catch (e) {
            console.error('getAllKurirChains ERROR:', e.message);
        }
    } else {
        console.log('Skipping Kurir (not connected)');
    }
    console.log('');

    // 3. getAllProcessorChains
    if (processorOk) {
        console.log('--- Processor Chains ---');
        try {
            const proc = await crossChain.getAllProcessorChains();
            console.log('Count:', proc.length);
            if (proc.length > 0) console.log('First chain:', JSON.stringify(proc[0], null, 2));
        } catch (e) {
            console.error('getAllProcessorChains ERROR:', e.message);
        }
    } else {
        console.log('Skipping Processor (not connected)');
    }
    console.log('');

    // 4. getAllRetailerChains
    if (retailerOk) {
        console.log('--- Retailer Chains ---');
        try {
            const ret = await crossChain.getAllRetailerChains();
            console.log('Count:', ret.length);
            if (ret.length > 0) console.log('First chain:', JSON.stringify(ret[0], null, 2));
        } catch (e) {
            console.error('getAllRetailerChains ERROR:', e.message);
        }
    } else {
        console.log('Skipping Retailer (not connected)');
    }

    process.exit(0);
}

main().catch(e => {
    console.error('Fatal:', e);
    process.exit(1);
});
