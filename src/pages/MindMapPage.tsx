import { motion } from 'framer-motion';
import { Loader2, Minus, Network, Plus, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DarkLiquidHero } from '../components/DarkLiquidHero';
import { GlassButton } from '../components/GlassButton';
import { EmptyState, ErrorNotice, LoadingBlock, MaterialSelector } from '../components/StateViews';
import { useMotion } from '../context/MotionContext';
import { api } from '../lib/api';
import type { MaterialSummary, MindMapNode, MindMapResponse } from '../shared/types';

interface LayoutNode {
  node: MindMapNode;
  depth: number;
  x: number;
  y: number;
  parentX?: number;
  parentY?: number;
  branchColor: string;
}

const NODE_WIDTH = 228;
const NODE_HEIGHT = 64;
const COL_GAP = 88;
const ROW_GAP = 22;

// Refined editorial studio branch colors (cobalt, emerald, raspberry, tangerine, lilac, navy)
const BRANCH_COLORS = [
  '#2b3cff', // vivid cobalt
  '#00a878', // emerald
  '#e8366f', // raspberry
  '#ff6a2b', // tangerine
  '#7e6df2', // deep lilac
  '#0e1030', // near-black navy
];

function layoutFullMindMap(root: MindMapNode) {
  const placed: LayoutNode[] = [];
  let leafCursor = 0;

  function place(node: MindMapNode, depth: number, branchColor: string): { y: number } {
    const children = node.children ?? [];
    const x = 40 + depth * (NODE_WIDTH + COL_GAP);

    let y = 0;
    if (children.length === 0) {
      y = 40 + leafCursor * (NODE_HEIGHT + ROW_GAP);
      leafCursor += 1;
    } else {
      const childYs: number[] = [];
      children.forEach((child, idx) => {
        const nextColor = depth === 0 ? BRANCH_COLORS[idx % BRANCH_COLORS.length] : branchColor;
        const pos = place(child, depth + 1, nextColor);
        childYs.push(pos.y);
      });
      y = (childYs[0] + childYs[childYs.length - 1]) / 2;
    }

    placed.push({
      node,
      depth,
      x,
      y,
      branchColor,
    });

    if (children.length > 0) {
      const childIdSet = new Set(children.map((c) => c.id));
      for (const item of placed) {
        if (childIdSet.has(item.node.id)) {
          item.parentX = x + NODE_WIDTH;
          item.parentY = y + NODE_HEIGHT / 2;
        }
      }
    }

    return { y };
  }

  place(root, 0, '#2b3cff');

  const maxX = Math.max(...placed.map((p) => p.x + NODE_WIDTH), 640) + 64;
  const maxY = Math.max(...placed.map((p) => p.y + NODE_HEIGHT), 420) + 64;

  return { nodes: placed, width: maxX, height: maxY };
}

export function MindMapPage({
  materials,
  initialMaterialId,
  autoGenerateMaterialId,
  onClearAutoGenerate,
  onGoToUpload,
  onStatsChanged,
}: {
  materials: MaterialSummary[];
  initialMaterialId: string;
  autoGenerateMaterialId: string | null;
  onClearAutoGenerate: () => void;
  onGoToUpload: () => void;
  onStatsChanged: () => Promise<void>;
}) {
  const { reducedMotion } = useMotion();
  const [selectedMaterialId, setSelectedMaterialId] = useState(
    initialMaterialId || materials[0]?.id || ''
  );
  const [mindMap, setMindMap] = useState<MindMapResponse | null>(null);
  const [selectedNode, setSelectedNode] = useState<MindMapNode | null>(null);
  const [zoom, setZoom] = useState(1);

  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const autoGenRef = useRef<string | null>(null);

  useEffect(() => {
    if (initialMaterialId) {
      setSelectedMaterialId(initialMaterialId);
    } else if (!selectedMaterialId && materials[0]?.id) {
      setSelectedMaterialId(materials[0].id);
    }
  }, [initialMaterialId, materials, selectedMaterialId]);

  const runGenerate = async (materialId: string) => {
    if (!materialId) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await api.generateMindMap(materialId);
      setMindMap(res.mindMap);
      setSelectedNode(res.mindMap.tree);
      setZoom(1);
      await onStatsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate mind map.');
    } finally {
      setGenerating(false);
    }
  };

  useEffect(() => {
    if (autoGenerateMaterialId && autoGenRef.current !== autoGenerateMaterialId) {
      autoGenRef.current = autoGenerateMaterialId;
      setSelectedMaterialId(autoGenerateMaterialId);
      onClearAutoGenerate();
      void runGenerate(autoGenerateMaterialId);
    }
  }, [autoGenerateMaterialId]);

  useEffect(() => {
    if (!selectedMaterialId || autoGenRef.current === selectedMaterialId) {
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getMindMap(selectedMaterialId)
      .then((res) => {
        if (!cancelled) {
          setMindMap(res.mindMap);
          setSelectedNode(res.mindMap ? res.mindMap.tree : null);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load mind map.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedMaterialId]);

  const layout = useMemo(() => {
    if (!mindMap) return null;
    return layoutFullMindMap(mindMap.tree);
  }, [mindMap]);

  return (
    <div className="space-y-8">
      <DarkLiquidHero
        compact
        eyebrow="Visual topic tree"
        titleSans="Mind"
        titleScript="map"
        subtitle="The entire topic tree displayed open at once with curved branches. Scroll or zoom to inspect every concept."
      />

      {materials.length === 0 ? (
        <EmptyState
          icon={<Network className="h-5 w-5" />}
          title="No materials to map yet"
          description="Upload a lecture PDF, text file, image, or notes to generate a full topic tree."
          action={
            <GlassButton variant="cobalt" size="md" onClick={onGoToUpload}>
              Go to Upload
            </GlassButton>
          }
        />
      ) : (
        <>
          <section className="glass-panel flex flex-col gap-4 rounded-2xl p-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="w-full lg:max-w-md">
              <MaterialSelector
                materials={materials}
                selectedId={selectedMaterialId}
                onChange={(id) => {
                  autoGenRef.current = null;
                  setSelectedMaterialId(id);
                }}
                disabled={generating}
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {mindMap && (
                <div className="flex items-center gap-1 rounded-full border border-[#0e1030]/14 bg-[#f6f7fb] p-1">
                  <button
                    type="button"
                    aria-label="Zoom out"
                    onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.1).toFixed(2))))}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[#0e1030] hover:bg-white"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    className="min-w-[48px] text-center text-xs font-semibold text-[#0e1030] tabular-nums hover:text-[#2b3cff]"
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    aria-label="Zoom in"
                    onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.1).toFixed(2))))}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[#0e1030] hover:bg-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <GlassButton
                variant="cobalt"
                size="md"
                disabled={generating || !selectedMaterialId}
                onClick={() => void runGenerate(selectedMaterialId)}
              >
                {generating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Mapping...</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-4 w-4" />
                    <span>{mindMap ? 'Regenerate map' : 'Generate mind map'}</span>
                  </>
                )}
              </GlassButton>
            </div>
          </section>

          {error && <ErrorNotice message={error} onDismiss={() => setError(null)} />}

          {generating && !mindMap ? (
            <LoadingBlock message="Building full topic map from your notes..." />
          ) : loading ? (
            <LoadingBlock message="Loading mind map..." />
          ) : !mindMap || !layout ? (
            <EmptyState
              icon={<Network className="h-5 w-5" />}
              title="Ready to map this material"
              description="Generate a full, always-open topic tree from your selected notes."
              action={
                <GlassButton
                  variant="cobalt"
                  size="md"
                  disabled={generating}
                  onClick={() => void runGenerate(selectedMaterialId)}
                >
                  Generate mind map
                </GlassButton>
              }
            />
          ) : (
            <div className="space-y-5">
              {mindMap.tree.children && mindMap.tree.children.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[#545773]">
                  {mindMap.tree.children.map((branch, idx) => {
                    const color = BRANCH_COLORS[idx % BRANCH_COLORS.length];
                    return (
                      <span key={branch.id} className="inline-flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                        <span className="font-medium text-[#0e1030]">{branch.label}</span>
                      </span>
                    );
                  })}
                </div>
              )}

              <section
                aria-label="Full mind map canvas"
                className="relative min-h-[520px] max-h-[70vh] overflow-auto rounded-2xl border border-[#0e1030]/12 bg-white"
              >
                <div
                  style={{
                    width: layout.width * zoom,
                    height: layout.height * zoom,
                    position: 'relative',
                  }}
                >
                  <div
                    style={{
                      width: layout.width,
                      height: layout.height,
                      transform: `scale(${zoom})`,
                      transformOrigin: 'top left',
                      position: 'relative',
                    }}
                  >
                    <svg
                      key={`edges-${mindMap.createdAt}`}
                      width={layout.width}
                      height={layout.height}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                    >
                      {layout.nodes.map((item) => {
                        if (item.parentX === undefined || item.parentY === undefined) return null;
                        const x1 = item.parentX;
                        const y1 = item.parentY;
                        const x2 = item.x;
                        const y2 = item.y + NODE_HEIGHT / 2;
                        const cx = (x1 + x2) / 2;
                        const d = `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`;
                        return (
                          <path
                            key={`edge-${item.node.id}`}
                            d={d}
                            fill="none"
                            stroke={item.branchColor}
                            strokeOpacity={0.78}
                            strokeWidth={item.depth === 1 ? 2.4 : 1.6}
                            strokeLinecap="round"
                            pathLength={1}
                            className="mindmap-branch-draw"
                            style={{
                              animationDelay: `${Math.min(0.6, (item.depth - 1) * 0.14)}s`,
                            }}
                          />
                        );
                      })}
                    </svg>

                    {layout.nodes.map((item) => {
                      const isSelected = selectedNode?.id === item.node.id;
                      const isRoot = item.depth === 0;
                      return (
                        <motion.button
                          key={`${mindMap.createdAt}-${item.node.id}`}
                          type="button"
                          onClick={() => setSelectedNode(item.node)}
                          initial={{ opacity: 0, x: isRoot ? 0 : reducedMotion ? -5 : -10 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{
                            duration: reducedMotion ? 0.72 : 0.45,
                            delay: Math.min(0.65, item.depth * 0.12),
                            ease: [0.22, 1, 0.36, 1],
                          }}
                          style={{
                            left: item.x,
                            top: item.y,
                            width: NODE_WIDTH,
                            height: NODE_HEIGHT,
                            backgroundColor: isRoot ? '#2b3cff' : '#f6f7fb',
                            borderColor: isRoot
                              ? '#2b3cff'
                              : isSelected
                              ? item.branchColor
                              : 'rgba(14, 16, 48, 0.14)',
                            color: isRoot ? '#ffffff' : '#0e1030',
                          }}
                          className="absolute flex items-center gap-3 rounded-xl border px-4 text-left transition-colors"
                        >
                          {!isRoot && (
                            <span
                              aria-hidden="true"
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: item.branchColor }}
                            />
                          )}
                          <span
                            className={`line-clamp-2 text-[13px] leading-tight ${
                              isRoot ? 'font-display font-semibold' : 'font-medium'
                            }`}
                          >
                            {item.node.label}
                          </span>
                        </motion.button>
                      );
                    })}
                  </div>
                </div>
              </section>

              {selectedNode && (
                <section className="glass-panel rounded-2xl px-6 py-5">
                  <h2 className="font-display text-lg font-semibold text-[#0e1030]">
                    {selectedNode.label}
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#545773]">
                    {selectedNode.summary ||
                      'Click any node in the map above to inspect its summary.'}
                  </p>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
