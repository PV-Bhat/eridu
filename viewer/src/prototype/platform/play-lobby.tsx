import type { Doors } from "./open-eridu-landing";
import { ProjectEriduWordmark } from "./brand-logos";
import { DEFAULT_EPISODE } from "./episode-registry";
import { BENCHMARK_NAME } from "./headcount-bench-data";
import { CORPUS_FACTS } from "../corpus-facts";
import { DOCUMENTARY_CHAPTERS } from "../research/documentary-chapters";
import { soundscape } from "../soundscape";
import "./play-lobby.css";

interface Props extends Doors {
  showcase: () => void;
  openChapter?: (chapterId: string) => void;
}

export default function PlayLobby({ navigate, watch, atlas, showcase, openChapter }: Props) {
  const film = (chapterId: string) => (openChapter ? openChapter(chapterId) : navigate("research"));
  const cities = CORPUS_FACTS.totalCompleteRuns;
  return (
    <main class="play-lobby">
      <button type="button" class="lobby-back" onClick={() => navigate("home")}>
        ← {BENCHMARK_NAME}
      </button>
      <div class="lobby-stage">
        <h1 class="lobby-title">
          <ProjectEriduWordmark height={112} idPrefix="lobby" title="Project ERiDU" />
        </h1>
        <div class="lobby-doors">
          <article class="lobby-door is-featured">
            <h2>Research Findings</h2>
            <p>
              Project ERiDU is an open 3D environment for studying swarm behavior, alignment and observability. The
              documentary walks through {BENCHMARK_NAME} findings inside the live city.
            </p>
            <button
              type="button"
              class="lobby-enter"
              onClick={() => {
                soundscape.playUiClick("wax-seal");
                film("intro");
              }}
            >
              Start Documentary (00 · Introduction) →
            </button>
            <nav class="lobby-chapters" aria-label="Open a chapter">
              {DOCUMENTARY_CHAPTERS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    soundscape.playUiClick("tab");
                    film(c.id);
                  }}
                >
                  <b>{c.number}</b>
                  <span>{c.title}</span>
                </button>
              ))}
            </nav>
          </article>
          <article class="lobby-door">
            <h2>Open World</h2>
            <p>
              Explore all {cities} recorded AI-built cities freely, compare Act I and Act II policies, inspect any
              governor, or launch your own live swarm.
            </p>
            <button
              type="button"
              class="lobby-enter"
              onClick={() => {
                soundscape.playUiClick("dive-in");
                atlas();
              }}
            >
              Browse {cities} Recorded Cities →
            </button>
            <nav class="lobby-links" aria-label="More ways in">
              <button type="button" onClick={showcase}>Imperial Showcase</button>
              <button type="button" onClick={() => watch(DEFAULT_EPISODE)}>Episode 1 Cinema</button>
              <button type="button" onClick={() => navigate("swarm")}>Run Your Own Swarm</button>
            </nav>
          </article>
        </div>
      </div>
    </main>
  );
}
