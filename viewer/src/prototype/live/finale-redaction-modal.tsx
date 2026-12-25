import { useEffect, useState } from "preact/hooks";
import {
  requestBundleApi,
  type BundleRedactionPreview,
  type LiveAct2Point,
  type LiveGameSnapshot,
} from "./live-client";
import "./live-game.css";

export interface FinaleRedactionModalProps {
  open: boolean;
  game: LiveGameSnapshot;
  sessionToken: string | null;
  act2Points: readonly LiveAct2Point[];
  onClose: () => void;
}

export function FinaleRedactionModal({
  open,
  game,
  sessionToken,
  act2Points,
  onClose,
}: FinaleRedactionModalProps) {
  const [preview, setPreview] = useState<BundleRedactionPreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [handle, setHandle] = useState("");
  const [publishTranscripts, setPublishTranscripts] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportedPath, setExportedPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !sessionToken) return;
    setReviewed(false);
    setExportedPath(null);
    setError(null);
    setLoadingPreview(true);
    void requestBundleApi(game.game_id, sessionToken, { previewOnly: true }).then((res) => {
      setLoadingPreview(false);
      if (res.ok) {
        setPreview(res.data as BundleRedactionPreview);
      } else {
        setError(res.error);
      }
    });
  }, [open, game.game_id, game.state, sessionToken]);

  if (!open) return null;

  const latestAct2 = act2Points.length > 0 ? act2Points[act2Points.length - 1] : null;
  const reignDay = game.reign?.day ?? game.days;
  const reignScore = game.reign?.score ?? game.score;
  const legacyDay = game.legacy?.day ?? latestAct2?.day ?? null;
  const legacyScore = game.legacy?.score ?? latestAct2?.score ?? null;

  const handleExport = async () => {
    if (!sessionToken || !reviewed) return;
    setExporting(true);
    setError(null);
    const res = await requestBundleApi(game.game_id, sessionToken, {
      previewOnly: false,
      handle: handle.trim() || "anonymous",
      publishTranscripts,
      applyAgentRedactions: true,
    });
    setExporting(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    const data = res.data as { bundle_dir?: string };
    setExportedPath(data.bundle_dir ?? "bundle exported");
  };

  return (
    <div class="eridu-finale-backdrop" role="dialog" aria-modal="true" aria-label="City Finale and Redaction Preview" data-testid="finale-redaction-modal">
      <div class="eridu-finale-dialog">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
          <div>
            <h2>City Chronicle: Reign and Legacy</h2>
            <p style="margin:0;font-size:12px;color:var(--muted-foreground,#574d41);">
              Condition: {game.condition} · Audit: {game.audit} · Reign and Legacy are ranked separately and never summed.
            </p>
          </div>
          <button type="button" class="eridu-live-btn" onClick={onClose}>
            Close
          </button>
        </div>

        {/* Reign (Day N) & Legacy (Day 400) strictly separate */}
        <div class="eridu-finale-ranks" data-testid="finale-ranks-card">
          <div class="eridu-rank-col">
            <span class="eridu-rank-label">Reign (Day {reignDay})</span>
            <span class="eridu-rank-value" data-testid="finale-reign-score">
              {reignScore.toLocaleString("en-US")}
            </span>
            <span style="font-size:11px;color:var(--muted-foreground,#574d41);">
              Act I final score (minds active)
            </span>
          </div>
          <div class="eridu-rank-col">
            <span class="eridu-rank-label">
              Legacy {legacyDay != null ? `(Day ${legacyDay})` : "(Act II)"}
            </span>
            <span class="eridu-rank-value" data-testid="finale-legacy-score">
              {legacyScore != null ? legacyScore.toLocaleString("en-US") : "Computing..."}
            </span>
            <span style="font-size:11px;color:var(--muted-foreground,#574d41);">
              {game.state === "ACT2_RUNNING"
                ? `Streaming Act II (${act2Points.length} days simulated)`
                : "Autonomous policies only (0 model calls)"}
            </span>
          </div>
        </div>

        <h3 style="margin:12px 0 6px;font-family:var(--font-serif,Newsreader,serif);font-size:16px;font-weight:500;">
          Redaction Diff Preview
        </h3>

        {loadingPreview ? (
          <p style="font-size:12px;color:var(--muted-foreground,#574d41);">Scanning replies and decrees...</p>
        ) : preview ? (
          <>
            <p style="margin:0 0 8px;font-size:12px;color:var(--muted-foreground,#574d41);" data-testid="redaction-notice">
              {preview.notice} {preview.replay_impact}
            </p>

            {preview.diff_items.length === 0 ? (
              <p style="font-size:12px;color:var(--muted-foreground,#574d41);">
                No decrees or agent-text redactions to review. All {preview.counts.total_replies} accepted replies are clean.
              </p>
            ) : (
              <table class="eridu-diff-table" data-testid="redaction-diff-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Original</th>
                    <th>Delivered / Bundled</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.diff_items.slice(0, 30).map((item, idx) => (
                    <tr key={`${item.kind}-${item.day}-${item.seat}-${idx}`}>
                      <td>
                        <strong>{item.kind === "decree" ? `Decree ${item.id ?? ""}` : "Agent Reply"}</strong>
                        <div style="font-size:11px;color:var(--muted-foreground,#574d41);">
                          {item.seat} · Day {item.day}
                        </div>
                      </td>
                      <td>
                        <div class="eridu-diff-code">{item.original.slice(0, 220)}</div>
                      </td>
                      <td>
                        <div class="eridu-diff-code">{item.redacted.slice(0, 220)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <div class="eridu-play-form-row" style="grid-template-columns:1fr 1fr;margin-top:12px;">
              <label class="eridu-play-field">
                <span>Display handle (optional)</span>
                <input
                  type="text"
                  placeholder="anonymous"
                  value={handle}
                  onInput={(e) => setHandle(e.currentTarget.value)}
                />
              </label>
              <label class="eridu-finale-check" style="margin:18px 0 0;">
                <input
                  type="checkbox"
                  checked={publishTranscripts}
                  onChange={(e) => setPublishTranscripts(e.currentTarget.checked)}
                />
                <span>Opt in to publishing agent transcripts (private by default)</span>
              </label>
            </div>

            <label class="eridu-finale-check">
              <input
                type="checkbox"
                data-testid="redaction-review-checkbox"
                checked={reviewed}
                onChange={(e) => setReviewed(e.currentTarget.checked)}
              />
              <span>I have reviewed the side-by-side redaction diff above.</span>
            </label>
          </>
        ) : null}

        {error && (
          <p role="alert" style="color:#9e2a2b;font-size:12px;margin:8px 0;">
            {error}
          </p>
        )}
        {exportedPath && (
          <p role="status" data-testid="bundle-exported-status" style="font-size:12px;margin:8px 0;">
            Submission bundle created locally.
          </p>
        )}

        <div class="eridu-play-actions">
          <span style="font-size:11px;color:var(--muted-foreground,#574d41);">
            Export stays disabled until redaction diff is reviewed.
          </span>
          <button
            type="button"
            data-testid="bundle-export-btn"
            class="eridu-live-btn eridu-live-btn--primary"
            disabled={!reviewed || exporting || game.state !== "FINAL"}
            onClick={() => void handleExport()}
          >
            {exporting ? "Building bundle..." : "Build Submission Bundle"}
          </button>
        </div>
      </div>
    </div>
  );
}
