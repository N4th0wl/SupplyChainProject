// ============================================================================
// SMARTPOULTRY EVM WEB3 CLIENT BRIDGE (ETHERS.JS)
// ============================================================================
// Hybrid On-Chain / Off-Chain Bridge used by all 4 SmartPoultry Backend Nodes:
// 1. Peternakan (Farmers)
// 2. Kurir (Leg 1 & Leg 2)
// 3. Processor
// 4. Retailer
//
// Features:
// - Anchors off-chain SHA-256 blocks to the SmartPoultrySupplyChain Solidity
//   contract on Ethereum / Polygon Amoy / Base Sepolia / Hardhat Localhost.
// - Gracefully degrades if the RPC node is offline so local development without
//   a running EVM node never fails or blocks database transactions.
// ============================================================================

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let ethersLib = null;
try {
    ethersLib = require('ethers');
} catch (e) {
    try {
        // Fallback to blockchain workspace node_modules if not installed locally
        ethersLib = require(path.join(__dirname, '..', 'node_modules', 'ethers'));
    } catch (_) {
        ethersLib = null;
    }
}

const NODE_TYPE_MAP = {
    NODE_PETERNAKAN: 1,
    FARMER: 1,
    NODE_KURIR: 2,
    NODE_KURIR_LEG1: 2,
    COURIER_LEG1: 2,
    NODE_PROCESSOR: 3,
    PROCESSOR: 3,
    NODE_KURIR_LEG2: 4,
    COURIER_LEG2: 4,
    NODE_RETAILER: 5,
    RETAILER: 5,
};

function toBytes32Hash(hexString) {
    if (!hexString || typeof hexString !== 'string') {
        return '0x' + '0'.repeat(64);
    }
    const clean = hexString.startsWith('0x') ? hexString.slice(2) : hexString;
    if (/^[0-9a-fA-F]{64}$/.test(clean)) {
        return '0x' + clean.toLowerCase();
    }
    const digest = crypto.createHash('sha256').update(String(hexString)).digest('hex');
    return '0x' + digest;
}

function loadContractConfig() {
    const configPath = path.join(__dirname, '..', 'deployments', 'contract-config.json');
    if (fs.existsSync(configPath)) {
        try {
            return JSON.parse(fs.readFileSync(configPath, 'utf8'));
        } catch (err) {
            return null;
        }
    }
    return null;
}

let cachedContract = null;
let cachedProvider = null;
let cachedWallet = null;
let cachedConfig = null;
let anchorQueue = Promise.resolve();

function getContractInstance() {
    if (!ethersLib) return null;

    const deployedConfig = loadContractConfig();
    const rpcUrl = process.env.BLOCKCHAIN_RPC_URL || 'http://127.0.0.1:8545';
    const contractAddress = process.env.SMART_CONTRACT_ADDRESS || (deployedConfig && deployedConfig.contractAddress);
    // Default Hardhat Account #0 private key for local dev if not specified
    const privateKey = process.env.BLOCKCHAIN_PRIVATE_KEY || '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';

    if (!contractAddress || !deployedConfig || !deployedConfig.abi) {
        return null;
    }

    if (cachedContract && cachedConfig && cachedConfig.contractAddress === contractAddress && cachedConfig.rpcUrl === rpcUrl) {
        return { contract: cachedContract, provider: cachedProvider, wallet: cachedWallet, config: cachedConfig };
    }

    try {
        const chainIdNum = Number(process.env.BLOCKCHAIN_CHAIN_ID || deployedConfig.chainId || 31337);
        const networkName = process.env.BLOCKCHAIN_NETWORK || deployedConfig.network || 'localhost';
        const staticNet = ethersLib.Network ? ethersLib.Network.from({ name: networkName, chainId: chainIdNum }) : undefined;
        if (ethersLib.FetchRequest) {
            const fetchReq = new ethersLib.FetchRequest(rpcUrl);
            fetchReq.timeout = Number(process.env.BLOCKCHAIN_RPC_TIMEOUT_MS || 2500);
            cachedProvider = new ethersLib.JsonRpcProvider(fetchReq, staticNet, staticNet ? { staticNetwork: staticNet } : undefined);
        } else {
            cachedProvider = new ethersLib.JsonRpcProvider(rpcUrl, staticNet, staticNet ? { staticNetwork: staticNet } : undefined);
        }
        cachedWallet = new ethersLib.Wallet(privateKey, cachedProvider);
        cachedContract = new ethersLib.Contract(contractAddress, deployedConfig.abi, cachedWallet);
        cachedConfig = {
            contractAddress,
            rpcUrl,
            network: networkName,
            chainId: chainIdNum,
        };
        return { contract: cachedContract, provider: cachedProvider, wallet: cachedWallet, config: cachedConfig };
    } catch (error) {
        return null;
    }
}

/**
 * Internal worker to anchor a single block to the EVM Smart Contract
 */
async function anchorBlockToEVMInternal({
    chainId,
    kodeBlock,
    blockIndex,
    tipeBlock,
    previousHash,
    currentHash,
    dataPayload,
    upstreamChainId = '',
    upstreamChainHash = '',
    nodeType = 'FARMER',
    statusChain = 'ACTIVE'
}) {
    const instance = getContractInstance();
    if (!instance) {
        return {
            onChain: false,
            reason: 'Smart contract not configured or ethers not loaded',
        };
    }

    try {
        let rawPayloadHash = null;
        if (dataPayload && typeof dataPayload === 'object' && dataPayload._meta && dataPayload._meta.payloadHash) {
            rawPayloadHash = dataPayload._meta.payloadHash;
        } else if (typeof dataPayload === 'string') {
            try {
                const parsed = JSON.parse(dataPayload);
                if (parsed && parsed._meta && parsed._meta.payloadHash) {
                    rawPayloadHash = parsed._meta.payloadHash;
                }
            } catch (_) {
                // fallback to hashing raw string
            }
        }
        if (!rawPayloadHash) {
            const payloadStr = typeof dataPayload === 'string' ? dataPayload : JSON.stringify(dataPayload || {});
            rawPayloadHash = crypto.createHash('sha256').update(payloadStr).digest('hex');
        }
        const payloadHashBytes32 = toBytes32Hash(rawPayloadHash);
        const prevBytes32 = toBytes32Hash(previousHash);
        const currBytes32 = toBytes32Hash(currentHash);
        const upstreamBytes32 = upstreamChainHash ? toBytes32Hash(upstreamChainHash) : '0x' + '0'.repeat(64);
        const numericNodeType = typeof nodeType === 'number' ? nodeType : (NODE_TYPE_MAP[nodeType] || 1);

        const tx = await instance.contract.anchorBlock(
            String(chainId),
            String(kodeBlock),
            Number(blockIndex || 0),
            String(tipeBlock),
            prevBytes32,
            currBytes32,
            payloadHashBytes32,
            String(upstreamChainId || ''),
            upstreamBytes32,
            numericNodeType,
            String(statusChain || 'ACTIVE')
        );

        const receipt = await tx.wait(1);
        console.log(`⛓️ [EVM On-Chain] Block ${kodeBlock} (${tipeBlock}) anchored! Tx: ${receipt.hash}`);

        return {
            onChain: true,
            txHash: receipt.hash,
            blockNumber: Number(receipt.blockNumber),
            contractAddress: instance.config.contractAddress,
            network: instance.config.network,
            chainId: instance.config.chainId,
        };
    } catch (error) {
        console.warn(`⚠️ [EVM Bridge] Off-chain fallback for ${kodeBlock} (${error.shortMessage || error.message})`);
        return {
            onChain: false,
            reason: error.shortMessage || error.message,
        };
    }
}

/**
 * Anchor a block to the EVM Smart Contract (serialized & non-blocking fault-tolerant)
 */
function anchorBlockToEVM(params) {
    const next = anchorQueue.then(() => anchorBlockToEVMInternal(params));
    anchorQueue = next.catch(() => {});
    return next;
}

/**
 * Verify a chain segment on the EVM Smart Contract
 */
async function verifyChainOnEVM(chainId) {
    const instance = getContractInstance();
    if (!instance) {
        return {
            evmAvailable: false,
            verifiedOnChain: false,
            message: 'EVM Smart Contract belum dikonfigurasi (mode Hybrid Off-Chain aktif)',
        };
    }

    try {
        const result = await instance.contract.verifyChainSegment(String(chainId));
        const exists = result[0];
        const continuityValid = result[1];
        const totalBlocks = Number(result[2]);
        const genesisHash = result[3];
        const latestBlockHash = result[4];
        const upstreamChainHash = result[5];

        return {
            evmAvailable: true,
            existsOnChain: exists,
            verifiedOnChain: exists && continuityValid,
            totalBlocksOnChain: totalBlocks,
            genesisHash,
            latestBlockHash,
            upstreamChainHash,
            contractAddress: instance.config.contractAddress,
            network: instance.config.network,
            chainId: instance.config.chainId,
        };
    } catch (error) {
        return {
            evmAvailable: false,
            verifiedOnChain: false,
            message: `EVM RPC offline (${error.shortMessage || error.message})`,
        };
    }
}

/**
 * Get global EVM contract status
 */
async function getEVMStatus() {
    const instance = getContractInstance();
    if (!instance) {
        return {
            connected: false,
            mode: 'OFF_CHAIN_SHA256',
            message: 'Berjalan dalam mode Off-Chain SHA-256 Ledger (Smart Contract belum di-deploy)',
        };
    }

    try {
        const [chainsCount, blocksCount, owner] = await instance.contract.getGlobalStats();
        return {
            connected: true,
            mode: 'HYBRID_EVM_ONCHAIN',
            network: instance.config.network,
            chainId: instance.config.chainId,
            contractAddress: instance.config.contractAddress,
            signerAddress: instance.wallet.address,
            contractOwner: owner,
            totalChainsAnchored: Number(chainsCount),
            totalBlocksAnchored: Number(blocksCount),
        };
    } catch (error) {
        return {
            connected: false,
            mode: 'HYBRID_FALLBACK_OFFCHAIN',
            contractAddress: instance.config.contractAddress,
            network: instance.config.network,
            message: `RPC node tidak terjangkau: ${error.shortMessage || error.message}`,
        };
    }
}

module.exports = {
    anchorBlockToEVM,
    verifyChainOnEVM,
    getEVMStatus,
    getEvmStatus: getEVMStatus,
    toBytes32Hash,
};
