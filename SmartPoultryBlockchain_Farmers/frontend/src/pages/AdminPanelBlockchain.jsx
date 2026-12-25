import { useState, useEffect, useCallback } from 'react'
import adminService from '../services/adminService'
import toast from 'react-hot-toast'
import '../styles/DashboardBlockchain.css'
import '../styles/AdminDashboard.css'

// ============================================================================
// CONSTANTS
// ============================================================================

const SEGMENT_DEFS = [
  { key: 'peternakan', label: 'Farm',      icon: '', color: '#10b981', short: 'Farm' },
  { key: 'kurir1',     label: 'Kurir 1',   icon: '', color: '#f59e0b', short: 'K1'   },
  { key: 'processor',  label: 'Processor', icon: '', color: '#8b5cf6', short: 'Proc' },
  { key: 'kurir2',     label: 'Kurir 2',   icon: '', color: '#f59e0b', short: 'K2'   },
  { key: 'retailer',   label: 'Retailer',  icon: '', color: '#ec4899', short: 'Ret'  },
]

const OVERALL_STATUS_CONFIG = {
  COMPLETE:    { label: 'Complete',    color: '#10b981', bg: 'rgba(16,185,129,0.12)',  icon: '' },
  IN_PROGRESS: { label: 'In Progress', color: '#f59e0b', bg: 'rgba(245,158,11,0.12)', icon: '' },
  FARM_ONLY:   { label: 'Farm Only',   color: '#6b7280', bg: 'rgba(107,114,128,0.12)', icon: '' },
}

const SEG_STATUS_COLOR = {
  ACTIVE:      '#10b981',
  COMPLETED:   '#3b82f6',
  TRANSFERRED: '#8b5cf6',
  FAILED:      '#ef4444',
  RECEIVED:    '#22c55e',
  WAITING:     '#f59e0b',
  NOT_LINKED:  '#4b5563',
}

const NODE_COLOR = {
  NODE_PETERNAKAN: '#10b981',
  NODE_KURIR:      '#f59e0b',
  NODE_PROCESSOR:  '#8b5cf6',
  NODE_RETAILER:   '#ec4899',
}

const BLOCK_CONFIG = {
  // Peternakan
  GENESIS:              { label: 'Genesis',           color: '#6366f1', icon: '' },
  KANDANG_AKTIF:        { label: 'Kandang Aktif',     color: '#10b981', icon: '' },
  DOC_MASUK:            { label: 'DOC Masuk',         color: '#f59e0b', icon: '' },
  LAPORAN_MORTALITY:    { label: 'Mortality',         color: '#ef4444', icon: '' },
  PEMAKAIAN_OBAT:       { label: 'Pemakaian Obat',   color: '#8b5cf6', icon: '' },
  PANEN:                { label: 'Panen',             color: '#22c55e', icon: '' },
  PANEN_DINI:           { label: 'Panen Dini',       color: '#eab308', icon: '' },
  GAGAL_PANEN:          { label: 'Gagal Panen',      color: '#dc2626', icon: '' },
  TRANSFER_PROCESSOR:   { label: 'Transfer',         color: '#3b82f6', icon: '' },
  // Kurir
  LINK_UPSTREAM:        { label: 'Link Upstream',    color: '#06b6d4', icon: '' },
  PICKUP_FARM:          { label: 'Pickup Farm',      color: '#10b981', icon: '' },
  DELIVERY_PROCESSOR:   { label: 'Delivery Processor', color: '#3b82f6', icon: '' },
  PICKUP_PROCESSOR:     { label: 'Pickup Processor', color: '#f59e0b', icon: '' },
  DELIVERY_RETAILER:    { label: 'Delivery Retailer', color: '#ec4899', icon: '' },
  // Processor
  RECEIVE_FROM_FARM:    { label: 'Terima dari Farm', color: '#10b981', icon: '' },
  NOTA_PENERIMAAN:      { label: 'Nota Penerimaan', color: '#3b82f6', icon: '' },
  PROCESSING:           { label: 'Processing',      color: '#8b5cf6', icon: '' },
  HALAL_CHECK:          { label: 'Halal Check',     color: '#06b6d4', icon: '' },
  QUALITY_CHECK:        { label: 'Quality Check',   color: '#f59e0b', icon: '' },
  LAPORAN_MASALAH:      { label: 'Laporan Masalah', color: '#ef4444', icon: '' },
  TRANSFER_TO_RETAIL:   { label: 'Transfer ke Retail', color: '#ec4899', icon: '' },
  // Retailer
  RECEIVE_FROM_PROCESSOR: { label: 'Terima dari Processor', color: '#10b981', icon: '' },
  RECEIVE_FROM_COURIER:   { label: 'Terima dari Kurir',     color: '#10b981', icon: '' },
  STOCK_IN:             { label: 'Stok Masuk',  color: '#8b5cf6', icon: '' },
  SALE_RECORDED:        { label: 'Penjualan',   color: '#f59e0b', icon: '' },
  STOCK_OUT:            { label: 'Stok Keluar', color: '#ef4444', icon: '' },
}

function getBlockCfg(tipeBlock) {
  return BLOCK_CONFIG[tipeBlock] || { label: tipeBlock || '?', color: '#6b7280', icon: '' }
}

function formatDate(d) {
  if (!d) return '-'
  try { return new Date(d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) }
  catch { return d }
}
function formatDateTime(d) {
  if (!d) return '-'
  try { return new Date(d).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) }
  catch { return d }
}
function truncHash(h) {
  if (!h) return '—'
  return `${h.slice(0, 8)}…${h.slice(-8)}`
}

// ============================================================================
// UNIFIED CHAIN CARD — shown in overview list
// ============================================================================
function UnifiedChainCard({ chain, onClick }) {
  const oc = OVERALL_STATUS_CONFIG[chain.overallStatus] || OVERALL_STATUS_CONFIG.FARM_ONLY
  const completedSegs = SEGMENT_DEFS.filter(s => chain.segmentStatus?.[s.key] !== null).length

  return (
    <div className="ubc-card" onClick={() => onClick(chain)} role="button" tabIndex={0}
      onKeyDown={e => e.key === 'Enter' && onClick(chain)}
      style={{ '--ubc-accent': oc.color }}>

      {/* Header row */}
      <div className="ubc-card-header">
        <div className="ubc-card-identity">
          <span className="ubc-cycle-id">Cycle #{chain.cycleId}</span>
          <span className="ubc-farm-name">{chain.namaPeternakan}</span>
        </div>
        <div className="ubc-header-right">
          <span className="ubc-overall-badge" style={{ color: oc.color, background: oc.bg }}>
            {oc.icon} {oc.label}
          </span>
          <span className="ubc-total-blocks">{chain.totalBlocks} blocks</span>
        </div>
      </div>

      {/* 5-segment pipeline */}
      <div className="ubc-pipeline">
        {SEGMENT_DEFS.map((seg, idx) => {
          const status = chain.segmentStatus?.[seg.key]
          const blocks = chain.segmentBlocks?.[seg.key] || 0
          const active = status !== null
          const color  = active ? seg.color : '#374151'
          return (
            <div key={seg.key} className="ubc-pipeline-wrap">
              <div className="ubc-seg" style={{ '--seg-color': color, opacity: active ? 1 : 0.4 }}>
                <div className="ubc-seg-dot" style={{ borderColor: color, background: active ? color : 'transparent' }}>
                  <span className="ubc-seg-icon">{seg.icon}</span>
                </div>
                <div className="ubc-seg-info">
                  <span className="ubc-seg-label" style={{ color: active ? color : '#6b7280' }}>{seg.label}</span>
                  {active ? (
                    <span className="ubc-seg-blocks">{blocks}b</span>
                  ) : (
                    <span className="ubc-seg-pending">—</span>
                  )}
                </div>
                {status && (
                  <div className="ubc-seg-status" style={{ background: SEG_STATUS_COLOR[status] || '#6b7280' }} />
                )}
              </div>
              {idx < SEGMENT_DEFS.length - 1 && (
                <div className="ubc-connector" style={{
                  background: chain.segmentStatus?.[SEGMENT_DEFS[idx + 1].key] !== null ? '#374151' : '#1f2937'
                }}>
                  <div className="ubc-connector-line" style={{
                    background: (active && chain.segmentStatus?.[SEGMENT_DEFS[idx + 1].key] !== null)
                      ? `linear-gradient(to right, ${seg.color}, ${SEGMENT_DEFS[idx + 1].color})`
                      : '#374151'
                  }} />
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Progress bar */}
      <div className="ubc-progress-bar">
        <div className="ubc-progress-fill" style={{ width: `${(completedSegs / 5) * 100}%` }} />
      </div>
      <div className="ubc-progress-label">{completedSegs}/5 segmen • Mulai: {formatDate(chain.createdAt)}</div>

      {/* Footer */}
      <div className="ubc-card-footer">
        <span className="ubc-genesis-hash">Genesis: {truncHash(chain.genesisHash)}</span>
        <span className="ubc-view-btn">Lihat Unified Timeline →</span>
      </div>
    </div>
  )
}

// ============================================================================
// UNIFIED DETAIL VIEW — timeline of all blocks from all segments
// ============================================================================
function UnifiedDetailView({ chain, validation, onValidate, validating, onBack }) {
  const [selectedBlock, setSelectedBlock] = useState(null)
  const timeline = chain?.unifiedTimeline || []

  // Group blocks by segment for segment summary
  const segSummary = SEGMENT_DEFS.map(s => ({
    ...s,
    status: chain?.segmentStatus?.[s.key],
    blocks: chain?.segmentBlocks?.[s.key] || 0,
  }))

  return (
    <div className="ubc-detail">
      {/* Back + actions */}
      <div className="ubc-detail-header">
        <button type="button" className="blockchain-back-btn" onClick={onBack}>
          ← Kembali
        </button>
        <div className="ubc-detail-title">
          <span className="ubc-detail-farm">{chain.namaPeternakan}</span>
          <span className="ubc-detail-cycle">Cycle #{chain.cycleId}</span>
          <span className="ubc-detail-total">{chain.totalBlocks} total blocks</span>
        </div>
        <div className="ubc-detail-actions">
          <button className="ubc-validate-btn" onClick={onValidate} disabled={validating}>
            {validating ? 'Validating…' : 'Validasi Chain'}
          </button>
        </div>
      </div>

      {/* Validation result */}
      {validation && (
        <div className={`ubc-validation-result ${validation.valid ? 'valid' : 'invalid'}`}>
          <div className="ubc-val-summary">{validation.summary || (validation.valid ? '✓ Chain valid' : '✗ Chain tidak valid')}</div>
          {validation.segments && (
            <div className="ubc-val-segs">
              {validation.segments.map((seg, i) => (
                <div key={i} className={`ubc-val-seg ${seg.found ? (seg.valid ? 'ok' : 'fail') : 'missing'}`}>
                  <span>{seg.label}</span>
                  <span>{!seg.found ? '— not linked' : seg.valid ? `✓ ${seg.totalBlocks}b` : '✗ ' + seg.message}</span>
                </div>
              ))}
            </div>
          )}
          {validation.transitions && validation.transitions.length > 0 && (
            <div className="ubc-val-transitions">
              <div className="ubc-val-trans-title">Hash Linkage:</div>
              {validation.transitions.map((t, i) => (
                <div key={i} className={`ubc-val-trans ${t.valid === true ? 'ok' : t.valid === false ? 'fail' : 'missing'}`}>
                  {t.message}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Segment pipeline summary */}
      <div className="ubc-detail-pipeline">
        {SEGMENT_DEFS.map((s, idx) => {
          const seg = segSummary[idx]
          const active = seg.status !== null
          return (
            <div key={s.key} className={`ubc-dp-seg ${active ? 'active' : 'pending'}`}
              style={{ '--seg-color': active ? s.color : '#374151' }}>
              <span className="ubc-dp-icon">{s.icon}</span>
              <div className="ubc-dp-info">
                <span className="ubc-dp-label">{s.label}</span>
                {active ? (
                  <span className="ubc-dp-stat" style={{ color: SEG_STATUS_COLOR[seg.status] || '#fff' }}>
                    {seg.status} · {seg.blocks}b
                  </span>
                ) : (
                  <span className="ubc-dp-stat" style={{ color: '#4b5563' }}>Belum ada data</span>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {/* Unified timeline */}
      <div className="ubc-timeline">
        {timeline.length === 0 ? (
          <div className="ubc-timeline-empty">Tidak ada block dalam unified timeline.</div>
        ) : (
          timeline.map((block, idx) => {
            const nodeColor = NODE_COLOR[block.node] || '#6b7280'
            const bcfg = getBlockCfg(block.TipeBlock)
            const isSelected = selectedBlock === idx
            let payload = block.DataPayload
            if (typeof payload === 'string') { try { payload = JSON.parse(payload) } catch { /* noop */ } }

            return (
              <div key={idx} className={`ubc-tl-item ${isSelected ? 'selected' : ''}`}
                onClick={() => setSelectedBlock(isSelected ? null : idx)}
                style={{ '--node-color': nodeColor }}>

                {/* Segment separator if first block of a new segment */}
                {(idx === 0 || timeline[idx - 1]?.segment !== block.segment) && (
                  <div className="ubc-tl-segment-header" style={{ borderColor: nodeColor }}>
                    <span className="ubc-tl-seg-icon">{block.nodeLabel}</span>
                    <span className="ubc-tl-seg-name">{block.segmentLabel}</span>
                    <div className="ubc-tl-seg-line" style={{ background: nodeColor }} />
                  </div>
                )}

                <div className="ubc-tl-block">
                  {/* Left: index + connector */}
                  <div className="ubc-tl-left">
                    <div className="ubc-tl-index" style={{ background: bcfg.color }}>
                      <span>{block.BlockIndex ?? idx}</span>
                    </div>
                    {idx < timeline.length - 1 && (
                      <div className="ubc-tl-connector-v"
                        style={{ background: timeline[idx + 1]?.segment !== block.segment ? 'transparent' : '#374151' }} />
                    )}
                  </div>

                  {/* Block card */}
                  <div className="ubc-tl-card">
                    <div className="ubc-tl-card-header">
                      <span className="ubc-tl-block-type" style={{ color: bcfg.color }}>
                        {bcfg.icon} {bcfg.label}
                      </span>
                      <div className="ubc-tl-card-right">
                        <span className="ubc-tl-node-badge" style={{ color: nodeColor, borderColor: nodeColor }}>
                          {block.nodeLabel}
                        </span>
                        <span className="ubc-tl-time">{formatDateTime(block.timestamp || block.CreatedAt)}</span>
                      </div>
                    </div>

                    <div className="ubc-tl-hashes">
                      <div className="ubc-tl-hash-row">
                        <span className="ubc-tl-hash-label">Prev</span>
                        <code className="ubc-tl-hash-val">{truncHash(block.PreviousHash)}</code>
                      </div>
                      <div className="ubc-tl-hash-row">
                        <span className="ubc-tl-hash-label">Curr</span>
                        <code className="ubc-tl-hash-val" style={{ color: bcfg.color }}>{truncHash(block.CurrentHash)}</code>
                      </div>
                    </div>

                    {/* Expanded payload */}
                    {isSelected && payload && (
                      <div className="ubc-tl-payload">
                        <div className="ubc-tl-payload-title">Data Payload</div>
                        <pre className="ubc-tl-payload-json">
                          {typeof payload === 'object' ? JSON.stringify(payload, null, 2) : String(payload)}
                        </pre>
                      </div>
                    )}
                    {!isSelected && (
                      <div className="ubc-tl-expand-hint">Klik untuk lihat payload →</div>
                    )}
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

// ============================================================================
// MAIN COMPONENT
// ============================================================================
function AdminPanelBlockchain() {
  const [overview, setOverview]               = useState(null)
  const [unifiedChains, setUnifiedChains]     = useState([])
  const [connectionStatus, setConnectionStatus] = useState({ peternakan: true, kurir: false, processor: false, retailer: false })
  const [selectedChain, setSelectedChain]     = useState(null)
  const [validation, setValidation]           = useState(null)
  const [loading, setLoading]                 = useState({ overview: true, blocks: false })
  const [validating, setValidating]           = useState(false)
  const [view, setView]                       = useState('overview') // overview | unified-detail
  const [searchQuery, setSearchQuery]         = useState('')
  const [filterStatus, setFilterStatus]       = useState('ALL')

  // Load unified overview
  const loadOverview = useCallback(async () => {
    setLoading(prev => ({ ...prev, overview: true }))
    try {
      const data = await adminService.getUnifiedOverview(searchQuery)
      setOverview(data)
      setUnifiedChains(data.unifiedChains || [])
      setConnectionStatus(data.connectionStatus || { peternakan: true, kurir: false, processor: false, retailer: false })
    } catch (error) {
      console.error('Failed to load unified overview:', error)
      toast.error('Gagal memuat data blockchain')
    } finally {
      setLoading(prev => ({ ...prev, overview: false }))
    }
  }, [searchQuery])

  useEffect(() => {
    const timer = setTimeout(() => { loadOverview() }, 300)
    return () => clearTimeout(timer)
  }, [loadOverview])

  const handleSelectChain = async (chain) => {
    setLoading(prev => ({ ...prev, blocks: true }))
    setValidation(null)
    try {
      // Fetch fresh unified chain detail (includes full timeline)
      const data = await adminService.getUnifiedChain(chain.cycleId)
      // Merge summary fields from overview into the detail response
      setSelectedChain({
        ...chain,
        unifiedTimeline: data.unifiedTimeline || [],
        supplyChainNodes: data.supplyChainNodes || chain.supplyChainNodes || [],
      })
      setView('unified-detail')
    } catch (err) {
      console.error('Fetch unified detail error, using cached timeline:', err)
      // Fallback: use cached timeline from overview
      setSelectedChain(chain)
      setView('unified-detail')
    } finally {
      setLoading(prev => ({ ...prev, blocks: false }))
    }
  }

  const handleValidate = async () => {
    if (!selectedChain) return
    setValidating(true)
    try {
      const result = await adminService.validateUnifiedChain(selectedChain.cycleId)
      setValidation(result)
      if (result.valid) {
        toast.success(result.summary || '✓ Unified chain valid!')
      } else {
        toast.error(result.summary || result.message || 'Chain tidak valid!')
      }
    } catch (error) {
      console.error('Validate unified chain error:', error)
      toast.error(error.response?.data?.error || 'Gagal memvalidasi chain')
    } finally {
      setValidating(false)
    }
  }

  const handleBack = () => {
    setView('overview')
    setSelectedChain(null)
    setValidation(null)
  }

  // Filtered chains
  const filteredChains = unifiedChains.filter(c => {
    if (filterStatus === 'ALL') return true
    if (filterStatus === 'COMPLETE')    return c.overallStatus === 'COMPLETE'
    if (filterStatus === 'IN_PROGRESS') return c.overallStatus === 'IN_PROGRESS'
    if (filterStatus === 'FARM_ONLY')   return c.overallStatus === 'FARM_ONLY'
    return true
  })

  return (
    <div className="blockchain-page">
      {/* Page Header */}
      <div className="blockchain-page-header">
        <div className="blockchain-header-content">
          <div className="blockchain-header-icon">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="1" y="4" width="6" height="6" rx="1" />
              <rect x="9" y="4" width="6" height="6" rx="1" />
              <rect x="17" y="4" width="6" height="6" rx="1" />
              <rect x="5" y="14" width="6" height="6" rx="1" />
              <rect x="13" y="14" width="6" height="6" rx="1" />
              <line x1="4" y1="10" x2="8" y2="14" />
              <line x1="12" y1="10" x2="16" y2="14" />
              <line x1="12" y1="10" x2="8" y2="14" />
              <line x1="20" y1="10" x2="16" y2="14" />
            </svg>
          </div>
          <div>
            <h1 id="admin-blockchain-title">Unified Blockchain Monitor</h1>
            <p className="blockchain-subtitle">
              {view === 'overview'
                ? `Admin Panel • ${filteredChains.length} Unified Chain`
                : `${selectedChain?.namaPeternakan} • Cycle #${selectedChain?.cycleId}`}
            </p>
          </div>
        </div>
        {view === 'unified-detail' && (
          <button className="blockchain-back-btn" onClick={handleBack}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="19" y1="12" x2="5" y2="12" />
              <polyline points="12 19 5 12 12 5" />
            </svg>
            Kembali
          </button>
        )}
      </div>

      {/* Connection banner */}
      <div className="blockchain-node-banner">
        <div className="node-banner-item">
          <span className="node-label">Chain Flow</span>
          <span className="node-value node-flow">
            {SEGMENT_DEFS.map((seg, idx) => {
              const connKey = seg.key === 'kurir1' || seg.key === 'kurir2' ? 'kurir' : seg.key
              const connected = connectionStatus[connKey] !== false
              return (
                <span key={seg.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span className="node-flow-item" style={{ color: connected ? seg.color : '#6b7280' }}>
                    <span className={`node-connection-dot ${connected ? 'connected' : ''}`}
                      style={{ background: connected ? seg.color : '#6b7280' }} />
                    {seg.icon} {seg.label}
                  </span>
                  {idx < SEGMENT_DEFS.length - 1 && <span className="node-arrow">→</span>}
                </span>
              )
            })}
          </span>
        </div>
        <div className="node-banner-divider" />
        <div className="node-banner-item">
          <span className="node-label">Mode</span>
          <span className="node-value">Admin Unified View</span>
        </div>
      </div>

      {/* ===== OVERVIEW VIEW ===== */}
      {view === 'overview' && (
        <>
          {/* Summary stats */}
          {overview && (
            <div className="unified-stats-grid">
              {[
                { key: 'peternakan', icon: '', label: 'Farm', color: '#10b981' },
                { key: 'kurir',      icon: '', label: 'Kurir',   color: '#f59e0b' },
                { key: 'processor',  icon: '', label: 'Processor', color: '#8b5cf6' },
                { key: 'retailer',   icon: '', label: 'Retailer',  color: '#ec4899' },
              ].map(node => (
                <div key={node.key} className="unified-stat-section">
                  <div className="unified-stat-header" style={{ borderColor: node.color }}>
                    <span className="unified-stat-node-icon">{node.icon}</span>
                    <span>{node.label}</span>
                    <span className={`unified-stat-connection ${connectionStatus[node.key] !== false ? 'connected' : 'disconnected'}`}>
                      ● {connectionStatus[node.key] !== false ? 'Connected' : 'Disconnected'}
                    </span>
                  </div>
                  <div className="unified-stat-row">
                    <div className="unified-stat-item">
                      <span className="unified-stat-value">{overview.stats?.[node.key]?.total || 0}</span>
                      <span className="unified-stat-label">Chains</span>
                    </div>
                    <div className="unified-stat-item">
                      <span className="unified-stat-value">{overview.stats?.[node.key]?.totalBlocks || 0}</span>
                      <span className="unified-stat-label">Blocks</span>
                    </div>
                  </div>
                </div>
              ))}

              {/* Total */}
              <div className="unified-stat-section unified-stat-total">
                <div className="unified-stat-header" style={{ borderColor: '#6366f1' }}>
                  <span className="unified-stat-node-icon"></span>
                  <span>Total Supply Chain</span>
                </div>
                <div className="unified-stat-row">
                  <div className="unified-stat-item">
                    <span className="unified-stat-value">{overview.totalChains || 0}</span>
                    <span className="unified-stat-label">Orders</span>
                  </div>
                  <div className="unified-stat-item">
                    <span className="unified-stat-value">{overview.totalBlocks || 0}</span>
                    <span className="unified-stat-label">Blocks</span>
                  </div>
                  <div className="unified-stat-item">
                    <span className="unified-stat-value">
                      {[connectionStatus.peternakan, connectionStatus.kurir, connectionStatus.processor, connectionStatus.retailer].filter(Boolean).length}/4
                    </span>
                    <span className="unified-stat-label">Nodes</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Search */}
          <div className="admin-search-container">
            <div className="admin-search-wrapper">
              <svg className="admin-search-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="text"
                className="admin-search-input"
                placeholder="Cari peternakan, cycle ID, status..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                id="admin-blockchain-search"
              />
              {searchQuery && (
                <button className="admin-search-clear" onClick={() => setSearchQuery('')}>✕</button>
              )}
            </div>
            <span className="admin-search-count">{filteredChains.length} unified chain ditemukan</span>
          </div>

          {/* Status filter tabs */}
          <div className="unified-filter-tabs">
            {[
              { key: 'ALL',         label: 'Semua',       count: unifiedChains.length },
              { key: 'COMPLETE',    label: 'Complete',  count: unifiedChains.filter(c => c.overallStatus === 'COMPLETE').length,    color: '#10b981' },
              { key: 'IN_PROGRESS', label: 'In Progress', count: unifiedChains.filter(c => c.overallStatus === 'IN_PROGRESS').length, color: '#f59e0b' },
              { key: 'FARM_ONLY',   label: 'Farm Only', count: unifiedChains.filter(c => c.overallStatus === 'FARM_ONLY').length,  color: '#6b7280' },
            ].map(f => (
              <button key={f.key}
                className={`filter-tab ${filterStatus === f.key ? 'active' : ''}`}
                onClick={() => setFilterStatus(f.key)}
                style={f.color ? { '--tab-color': f.color } : {}}>
                {f.label}
                <span className="filter-tab-count">{f.count}</span>
              </button>
            ))}
          </div>

          {/* Chain list */}
          <div className="blockchain-chains-section">
            <h2 className="blockchain-section-title">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
              </svg>
              Unified Supply Chain — Satu Chain per Order
            </h2>

            {loading.overview ? (
              <div className="blockchain-loading">
                <div className="blockchain-spinner" />
                <p>Membangun unified chain dari semua node…</p>
              </div>
            ) : filteredChains.length === 0 ? (
              <div className="blockchain-empty">
                <div className="blockchain-empty-icon"></div>
                <h3>Tidak ada unified chain ditemukan</h3>
                <p>Coba ubah filter atau pastikan semua node terkoneksi.</p>
              </div>
            ) : (
              <div className="ubc-card-grid">
                {filteredChains.map((chain) => (
                  <UnifiedChainCard
                    key={chain.cycleId}
                    chain={chain}
                    onClick={handleSelectChain}
                  />
                ))}
              </div>
            )}

            {loading.blocks && (
              <div className="blockchain-loading" style={{ marginTop: 24 }}>
                <div className="blockchain-spinner" />
                <p>Memuat unified timeline…</p>
              </div>
            )}
          </div>
        </>
      )}

      {/* ===== DETAIL VIEW ===== */}
      {view === 'unified-detail' && selectedChain && (
        <UnifiedDetailView
          chain={selectedChain}
          validation={validation}
          onValidate={handleValidate}
          validating={validating}
          onBack={handleBack}
        />
      )}
    </div>
  )
}

export default AdminPanelBlockchain
