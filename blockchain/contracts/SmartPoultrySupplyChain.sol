// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title SmartPoultrySupplyChain
 * @notice On-chain immutable ledger & cross-chain anchor for the 4-Node SmartPoultry ecosystem:
 *         1. Peternakan (Farmers)
 *         2. Kurir Leg 1 (Farm -> Processor)
 *         3. Processor (Slaughterhouse / Processing / Halal / QC)
 *         4. Kurir Leg 2 (Processor -> Retailer)
 *         5. Retailer (Warehouse / POS / Consumer QR Traceability)
 */
contract SmartPoultrySupplyChain {
    enum NodeType {
        UNKNOWN,
        FARMER,
        COURIER_LEG1,
        PROCESSOR,
        COURIER_LEG2,
        RETAILER
    }

    struct OnChainBlock {
        string chainId;
        string kodeBlock;
        uint256 blockIndex;
        string tipeBlock;
        bytes32 previousHash;
        bytes32 currentHash;
        bytes32 payloadHash;
        uint8 nodeType;
        uint256 timestamp;
        address recorder;
    }

    struct ChainSegment {
        string chainId;
        uint8 nodeType;
        bytes32 genesisHash;
        bytes32 latestBlockHash;
        string upstreamChainId;
        bytes32 upstreamChainHash;
        uint256 totalBlocks;
        string status;
        uint256 createdAt;
        uint256 updatedAt;
        bool exists;
    }

    address public owner;
    uint256 public totalChainsAnchored;
    uint256 public totalBlocksAnchored;

    mapping(address => bool) public authorizedNodes;
    mapping(bytes32 => ChainSegment) private chainSegments;
    mapping(bytes32 => OnChainBlock[]) private chainBlocks;
    mapping(bytes32 => mapping(uint256 => bytes32)) public blockHashByIndex;
    bytes32[] private allChainKeys;

    event NodeAuthorized(address indexed node, bool status);
    event ChainInitialized(
        string indexed chainIdHash,
        string chainId,
        uint8 nodeType,
        bytes32 genesisHash,
        string upstreamChainId,
        bytes32 upstreamChainHash,
        uint256 timestamp
    );
    event BlockAnchored(
        string indexed chainIdHash,
        string chainId,
        string kodeBlock,
        uint256 blockIndex,
        string tipeBlock,
        bytes32 previousHash,
        bytes32 currentHash,
        bytes32 payloadHash,
        uint8 nodeType,
        address recorder,
        uint256 timestamp
    );
    event ChainStatusUpdated(
        string indexed chainIdHash,
        string chainId,
        string status,
        uint256 timestamp
    );

    modifier onlyAuthorized() {
        require(authorizedNodes[msg.sender] || msg.sender == owner, "Not authorized node");
        _;
    }

    constructor() {
        owner = msg.sender;
        authorizedNodes[msg.sender] = true;
    }

    function setAuthorizedNode(address node, bool status) external {
        require(msg.sender == owner, "Only owner");
        authorizedNodes[node] = status;
        emit NodeAuthorized(node, status);
    }

    /**
     * @notice Anchor a block from any of the 4 off-chain nodes onto the EVM blockchain
     */
    function anchorBlock(
        string calldata chainId,
        string calldata kodeBlock,
        uint256 blockIndex,
        string calldata tipeBlock,
        bytes32 previousHash,
        bytes32 currentHash,
        bytes32 payloadHash,
        string calldata upstreamChainId,
        bytes32 upstreamChainHash,
        uint8 nodeType,
        string calldata statusChain
    ) external onlyAuthorized returns (uint256) {
        require(bytes(chainId).length > 0, "chainId required");
        require(currentHash != bytes32(0), "currentHash required");

        bytes32 chainKey = keccak256(abi.encodePacked(chainId));
        ChainSegment storage segment = chainSegments[chainKey];

        bytes32 existingHash = blockHashByIndex[chainKey][blockIndex];
        if (existingHash != bytes32(0)) {
            require(existingHash == currentHash, "Block index already anchored with different hash");
            return chainBlocks[chainKey].length;
        }

        if (!segment.exists) {
            segment.chainId = chainId;
            segment.nodeType = nodeType;
            segment.genesisHash = currentHash;
            segment.latestBlockHash = currentHash;
            segment.upstreamChainId = upstreamChainId;
            segment.upstreamChainHash = upstreamChainHash;
            segment.totalBlocks = 0;
            segment.status = bytes(statusChain).length > 0 ? statusChain : "ACTIVE";
            segment.createdAt = block.timestamp;
            segment.updatedAt = block.timestamp;
            segment.exists = true;

            allChainKeys.push(chainKey);
            totalChainsAnchored += 1;

            emit ChainInitialized(
                chainId,
                chainId,
                nodeType,
                currentHash,
                upstreamChainId,
                upstreamChainHash,
                block.timestamp
            );
        } else {
            // Verify hash continuity if blocks are anchored sequentially
            if (segment.totalBlocks > 0 && blockIndex > 0) {
                bytes32 prevRecorded = blockHashByIndex[chainKey][blockIndex - 1];
                if (prevRecorded != bytes32(0)) {
                    require(previousHash == prevRecorded, "Previous hash mismatch on-chain");
                }
            }
            if (blockIndex == 0) {
                segment.genesisHash = currentHash;
            }
            segment.latestBlockHash = currentHash;
            if (bytes(upstreamChainId).length > 0 && bytes(segment.upstreamChainId).length == 0) {
                segment.upstreamChainId = upstreamChainId;
            }
            if (upstreamChainHash != bytes32(0) && segment.upstreamChainHash == bytes32(0)) {
                segment.upstreamChainHash = upstreamChainHash;
            }
            if (bytes(statusChain).length > 0) {
                segment.status = statusChain;
            }
            segment.updatedAt = block.timestamp;
        }

        OnChainBlock memory newBlock = OnChainBlock({
            chainId: chainId,
            kodeBlock: kodeBlock,
            blockIndex: blockIndex,
            tipeBlock: tipeBlock,
            previousHash: previousHash,
            currentHash: currentHash,
            payloadHash: payloadHash,
            nodeType: nodeType,
            timestamp: block.timestamp,
            recorder: msg.sender
        });

        chainBlocks[chainKey].push(newBlock);
        blockHashByIndex[chainKey][blockIndex] = currentHash;
        segment.totalBlocks += 1;
        totalBlocksAnchored += 1;

        emit BlockAnchored(
            chainId,
            chainId,
            kodeBlock,
            blockIndex,
            tipeBlock,
            previousHash,
            currentHash,
            payloadHash,
            nodeType,
            msg.sender,
            block.timestamp
        );

        return chainBlocks[chainKey].length;
    }

    /**
     * @notice Update chain status on-chain (ACTIVE, COMPLETED, TRANSFERRED, FAILED)
     */
    function updateChainStatus(string calldata chainId, string calldata status) external onlyAuthorized {
        bytes32 chainKey = keccak256(abi.encodePacked(chainId));
        require(chainSegments[chainKey].exists, "Chain not found");
        chainSegments[chainKey].status = status;
        chainSegments[chainKey].updatedAt = block.timestamp;
        emit ChainStatusUpdated(chainId, chainId, status, block.timestamp);
    }

    /**
     * @notice Verify an off-chain block against the immutable on-chain record
     */
    function verifyBlockOnChain(
        string calldata chainId,
        uint256 blockIndex,
        bytes32 expectedCurrentHash
    ) external view returns (bool verified, bytes32 onChainHash) {
        bytes32 chainKey = keccak256(abi.encodePacked(chainId));
        onChainHash = blockHashByIndex[chainKey][blockIndex];
        verified = (onChainHash != bytes32(0) && onChainHash == expectedCurrentHash);
    }

    /**
     * @notice Verify entire chain segment continuity on-chain
     */
    function verifyChainSegment(string calldata chainId)
        external
        view
        returns (
            bool exists,
            bool continuityValid,
            uint256 totalBlocks,
            bytes32 genesisHash,
            bytes32 latestBlockHash,
            bytes32 upstreamChainHash
        )
    {
        bytes32 chainKey = keccak256(abi.encodePacked(chainId));
        ChainSegment memory seg = chainSegments[chainKey];
        if (!seg.exists) {
            return (false, false, 0, bytes32(0), bytes32(0), bytes32(0));
        }

        OnChainBlock[] memory blocks = chainBlocks[chainKey];
        bool valid = blocks.length > 0;
        for (uint256 i = 1; i < blocks.length; i++) {
            if (blocks[i].blockIndex == blocks[i - 1].blockIndex + 1) {
                if (blocks[i].previousHash != blocks[i - 1].currentHash) {
                    valid = false;
                    break;
                }
            }
        }

        return (
            true,
            valid,
            seg.totalBlocks,
            seg.genesisHash,
            seg.latestBlockHash,
            seg.upstreamChainHash
        );
    }

    function getChainSegment(string calldata chainId) external view returns (ChainSegment memory) {
        bytes32 chainKey = keccak256(abi.encodePacked(chainId));
        return chainSegments[chainKey];
    }

    function getChainBlocks(string calldata chainId) external view returns (OnChainBlock[] memory) {
        bytes32 chainKey = keccak256(abi.encodePacked(chainId));
        return chainBlocks[chainKey];
    }

    function getGlobalStats()
        external
        view
        returns (uint256 chainsCount, uint256 blocksCount, address contractOwner)
    {
        return (totalChainsAnchored, totalBlocksAnchored, owner);
    }
}
