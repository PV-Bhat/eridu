import { useEffect, useRef } from "preact/hooks";
import { DOCUMENTARY_CHAPTERS, beatAt, stepBeat, type BeatPosition } from "./documentary-chapters";
import { DocumentaryVisual } from "./documentary-visuals";

interface Props {
  at: BeatPosition;
  /** Changes on every seek, so the progress bar and drawing restart even on the same beat. */
  take: number;
  playing: boolean;
  /** The 3D city for this beat is still opening. The clock waits for it. */
  waiting: boolean;
  telemetry: string;
  canDive: boolean;
  seek: (at: BeatPosition) => void;
  toggle: () => void;
  finish: () => void;
  dive: () => void;
}

export function DocumentaryDeck({
  at,
  take,
  playing,
  waiting,
  telemetry,
  canDive,
  seek,
  toggle,
  finish,
  dive,
}: Props) {
  const chapter = DOCUMENTARY_CHAPTERS[at.chapter]!;
  const beat = beatAt(at);
  const previous = stepBeat(at, -1);
  const next = stepBeat(at, 1);
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    page.current?.scrollTo(0, 0);
  }, [take]);
  return (
    <div class="film">
      <nav class="film-chapters" aria-label="Documentary chapters">
        {DOCUMENTARY_CHAPTERS.map((c, i) => (
          <button
            key={c.id}
            type="button"
            aria-current={i === at.chapter}
            title={c.title}
            onClick={() => seek({ chapter: i, beat: 0 })}
          >
            <b>{c.number}</b> {c.shortTitle}
          </button>
        ))}
      </nav>
      <div class="film-page" ref={page}>
        <p class="film-question">{chapter.question}</p>
        <article key={beat.id} aria-live={playing ? "off" : "polite"}>
          <small>
            {beat.kicker} · Day {beat.day}
          </small>
          <h1>{beat.title}</h1>
          <p class="film-narration">{beat.narration}</p>
          <dl class="film-metric">
            <dt>{beat.metric.label}</dt>
            <dd>
              <b>{beat.metric.value}</b>
              {beat.metric.delta && <span>{beat.metric.delta}</span>}
            </dd>
          </dl>
          <DocumentaryVisual key={take} id={beat.visualId} />
        </article>
      </div>
      <div class="film-transport">
        <div class="film-beats">
          {chapter.beats.map((b, i) => (
            <button
              key={b.id}
              type="button"
              aria-current={i === at.beat}
              aria-label={`Part ${i + 1} of ${chapter.beats.length}: ${b.title}`}
              title={b.title}
              onClick={() => seek({ chapter: at.chapter, beat: i })}
            >
              <span data-done={i < at.beat}>
                {i === at.beat && (
                  <i
                    key={take}
                    style={{
                      animationDuration: b.durationSec + "s",
                      animationPlayState: playing && !waiting ? "running" : "paused",
                    }}
                    onAnimationEnd={finish}
                  />
                )}
              </span>
            </button>
          ))}
        </div>
        <div class="film-controls">
          <button type="button" class="film-play" aria-keyshortcuts="Space" onClick={toggle}>
            {playing ? "Pause" : "Play"}
          </button>
          <button
            type="button"
            aria-keyshortcuts="K ArrowLeft"
            title="Previous (K)"
            disabled={!previous}
            onClick={() => previous && seek(previous)}
          >
            Prev
          </button>
          <button
            type="button"
            aria-keyshortcuts="J ArrowRight"
            title="Next (J)"
            disabled={!next}
            onClick={() => next && seek(next)}
          >
            Next
          </button>
          <output class="film-telemetry">{telemetry}</output>
        </div>
        {void canDive}
        {void dive}
      </div>
    </div>
  );
}
