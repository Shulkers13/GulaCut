import { useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Plus, Search, Trash2 } from "lucide-react";
import { useStore } from "../store";
import * as A from "../actions";
import { EFFECTS, EFFECT_CATS, TRANSITIONS, TRANS_CATS } from "../engine/catalog";
import { engine } from "../engine/engine";
import { pickFiles } from "../lib/pick";
import { Btn, Empty, Section, Slider } from "./ui";
import type { EffectInst } from "../types";

export function EffectsBrowser() {
  const [q, setQ] = useState("");
  const [, setTick] = useState(0);
  const presets = A.loadPresets<EffectInst[]>("cf:fxpresets");
  const sel = useStore((s) => s.selection);
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line p-2">
        <div className="flex items-center gap-1.5 rounded border border-line bg-bg2 px-2 focus-within:border-acc">
          <Search size={13} className="text-mut" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar efeitos…" className="w-full bg-transparent py-1.5 text-[12px] outline-none" />
        </div>
        <p className="mt-1.5 text-[10.5px] text-mut">Clique em + (ou arraste sobre um clipe) para aplicar. {sel.length ? "" : "Selecione um clipe primeiro."}</p>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {EFFECT_CATS.map((cat) => {
          const items = EFFECTS.filter((e) => e.cat === cat && e.name.toLowerCase().includes(q.toLowerCase()));
          if (!items.length) return null;
          return (
            <Section key={cat} title={cat}>
              <div className="space-y-1">
                {items.map((e) => (
                  <div
                    key={e.id}
                    draggable
                    onDragStart={(ev) => ev.dataTransfer.setData("application/x-effect", e.id)}
                    onDoubleClick={() => A.addEffect(e.id)}
                    className="group flex cursor-grab items-center justify-between rounded-md border border-line bg-bg2 px-2 py-1.5 hover:border-acc"
                    title={e.desc}
                  >
                    <div>
                      <div className="text-[12px]">{e.name}</div>
                      <div className="text-[10px] text-mut">{e.desc}</div>
                    </div>
                    <Btn variant="solid" onClick={() => A.addEffect(e.id)} title="Aplicar ao clipe selecionado">
                      <Plus size={13} />
                    </Btn>
                  </div>
                ))}
              </div>
            </Section>
          );
        })}
        <Section title="Predefinições salvas">
          {presets.length === 0 && <p className="text-[11px] text-mut">Salve a pilha de efeitos de um clipe na aba “Efeitos” do painel direito.</p>}
          {presets.map((p) => (
            <div key={p.name} className="mb-1 flex items-center justify-between rounded-md border border-line bg-bg2 px-2 py-1">
              <span className="truncate text-[12px]">{p.name}</span>
              <span className="flex gap-1">
                <Btn
                  variant="solid"
                  onClick={() => {
                    const s = useStore.getState();
                    if (!s.selection.length) return A.toast("Selecione um clipe.");
                    A.patchClips(s.selection, (c) => ({ effects: [...c.effects, ...p.data.map((e) => ({ ...e, id: Math.random().toString(36).slice(2, 9) }))] }), `Predefinição ${p.name}`);
                  }}
                >
                  Aplicar
                </Btn>
                <Btn
                  onClick={() => {
                    A.deletePreset("cf:fxpresets", p.name);
                    setTick((x) => x + 1);
                  }}
                  title="Excluir predefinição"
                >
                  <Trash2 size={12} />
                </Btn>
              </span>
            </div>
          ))}
        </Section>
      </div>
    </div>
  );
}

export function TransitionsBrowser() {
  const sel = useStore((s) => s.selection);
  return (
    <div className="flex h-full flex-col">
      <p className="border-b border-line p-2 text-[10.5px] text-mut">
        Selecione um clipe e escolha aplicar na <b>entrada</b> ou na <b>saída</b>. Também é possível arrastar sobre a metade esquerda/direita do clipe. Para um crossfade entre dois clipes, sobreponha-os na mesma faixa (ou em faixas diferentes) e use Fade/Dissolver na entrada do clipe superior. {sel.length ? "" : "(Nenhum clipe selecionado)"}
      </p>
      <div className="min-h-0 flex-1 overflow-auto">
        {TRANS_CATS.map((cat) => (
          <Section key={cat} title={cat}>
            <div className="space-y-1">
              {TRANSITIONS.filter((t) => t.cat === cat).map((t) => (
                <div key={t.id} draggable onDragStart={(e) => e.dataTransfer.setData("application/x-trans", t.id)} className="flex cursor-grab items-center justify-between rounded-md border border-line bg-bg2 px-2 py-1.5 hover:border-acc">
                  <span className="text-[12px]">{t.name}</span>
                  <span className="flex gap-1">
                    <Btn variant="solid" onClick={() => A.applyTransition(t.id, "in")} title="Aplicar na entrada do clipe">
                      <ArrowDownToLine size={12} /> Entrada
                    </Btn>
                    <Btn variant="solid" onClick={() => A.applyTransition(t.id, "out")} title="Aplicar na saída do clipe">
                      <ArrowUpFromLine size={12} /> Saída
                    </Btn>
                  </span>
                </div>
              ))}
            </div>
          </Section>
        ))}
      </div>
    </div>
  );
}

const EMOJIS = ["😀", "😂", "😍", "🔥", "✨", "👍", "❤️", "🎬", "🎵", "⭐", "💡", "🚀", "🎉", "⚡", "📌", "✅"];

export function TextPanel() {
  const shapes: { k: Parameters<typeof A.addShape>[0]; l: string }[] = [
    { k: "rect", l: "Retângulo" },
    { k: "ellipse", l: "Elipse" },
    { k: "triangle", l: "Triângulo" },
    { k: "star", l: "Estrela" },
    { k: "arrow", l: "Seta" },
    { k: "line", l: "Linha" },
  ];
  const tpls: { k: A.TextTemplate; l: string; d: string }[] = [
    { k: "title", l: "Título animado", d: "Zoom de entrada + fade" },
    { k: "plain", l: "Texto simples", d: "Texto livre" },
    { k: "subtitle", l: "Subtítulo", d: "Faixa translúcida" },
    { k: "lower", l: "Terço inferior", d: "Nome + cargo com slide" },
    { k: "credits", l: "Créditos rolantes", d: "Rolagem com keyframes" },
    { k: "caption", l: "Legenda", d: "Entra na lista de legendas (SRT)" },
  ];
  return (
    <div className="h-full overflow-auto">
      <Section title="Modelos de texto">
        <div className="grid grid-cols-2 gap-2">
          {tpls.map((t) => (
            <button key={t.k} onClick={() => A.addText(t.k)} className="rounded-lg border border-line bg-bg2 p-2 text-left hover:border-acc">
              <div className="text-[12px] font-medium">{t.l}</div>
              <div className="text-[10px] text-mut">{t.d}</div>
            </button>
          ))}
        </div>
        <p className="mt-2 text-[10.5px] text-mut">O texto é inserido no cursor, na faixa de texto. Edite conteúdo, fonte, cor, contorno e animações em Propriedades.</p>
      </Section>
      <Section title="Formas e setas">
        <div className="grid grid-cols-3 gap-2">
          {shapes.map((s) => (
            <Btn key={s.k} variant="solid" onClick={() => A.addShape(s.k)}>
              {s.l}
            </Btn>
          ))}
        </div>
      </Section>
      <Section title="Emojis">
        <div className="grid grid-cols-8 gap-1">
          {EMOJIS.map((e) => (
            <button key={e} onClick={() => A.addEmoji(e)} className="rounded p-1 text-[18px] hover:bg-bg3">
              {e}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Imagem sobreposta">
        <p className="text-[11px] text-mut">Importe uma imagem (PNG com transparência funciona) e arraste para uma faixa de vídeo acima do vídeo principal. Ajuste posição, escala e opacidade em Propriedades.</p>
      </Section>
    </div>
  );
}

export function SubtitlesPanel() {
  const clips = useStore((s) => s.project.clips);
  const fps = useStore((s) => s.project.fps);
  const subs = clips.filter((c) => c.type === "text" && c.text?.subtitle).sort((a, b) => a.start - b.start);
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap gap-1 border-b border-line p-2">
        <Btn variant="primary" onClick={() => A.newSubtitle()}>
          <Plus size={13} /> Nova legenda
        </Btn>
        <Btn variant="solid" onClick={() => pickFiles(".srt,.vtt", false, (f) => void A.importSubtitles(f[0]))}>
          Importar SRT/VTT
        </Btn>
        <Btn variant="solid" onClick={() => A.exportSubtitles()}>
          Exportar SRT
        </Btn>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-auto p-2">
        {subs.length === 0 && <Empty>Nenhuma legenda. Importe um arquivo .srt/.vtt ou crie uma nova legenda no cursor.</Empty>}
        {subs.map((c) => (
          <div key={c.id} className="rounded-lg border border-line bg-bg2 p-2">
            <div className="mb-1 flex items-center gap-1 text-[11px] text-mut">
              <button className="rounded px-1 hover:bg-bg3 hover:text-fg" onClick={() => { engine.pause(); engine.seek(c.start); A.selectClip(c.id); }} title="Ir para a legenda">
                ▶
              </button>
              <span>Início</span>
              <input type="number" step={1 / fps} value={Number(c.start.toFixed(2))} onChange={(e) => A.patchClips([c.id], { start: Math.max(0, +e.target.value) }, "Legenda", `s${c.id}`)} className="w-16 rounded border border-line bg-bg1 px-1 text-fg" />
              <span>Dur.</span>
              <input type="number" step={0.1} min={0.1} value={Number(c.duration.toFixed(2))} onChange={(e) => A.patchClips([c.id], { duration: Math.max(0.1, +e.target.value) }, "Legenda", `d${c.id}`)} className="w-14 rounded border border-line bg-bg1 px-1 text-fg" />
              <button className="ml-auto rounded p-1 hover:bg-bg3 hover:text-bad" onClick={() => A.deleteClips([c.id], false)} title="Excluir legenda">
                <Trash2 size={12} />
              </button>
            </div>
            <textarea
              value={c.text!.content}
              rows={2}
              onChange={(e) => A.patchClips([c.id], (x) => ({ text: { ...x.text!, content: e.target.value }, label: e.target.value.split("\n")[0].slice(0, 30) }), "Texto da legenda", `t${c.id}`)}
              className="w-full resize-none rounded border border-line bg-bg1 px-1.5 py-1 text-[12px] outline-none focus:border-acc"
            />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ToolsPanel() {
  const sel = useStore((s) => s.selection);
  const clip = useStore((s) => s.project.clips.find((c) => c.id === s.selection[0]));
  const [scene, setScene] = useState(0.18);
  const [sdb, setSdb] = useState(-40);
  const [smin, setSmin] = useState(0.5);
  const one = sel.length === 1 && clip;
  return (
    <div className="h-full overflow-auto">
      {!one && <p className="border-b border-line p-3 text-[11px] text-mut">Selecione um clipe na Timeline para usar as ferramentas abaixo.</p>}
      <Section title="Silêncio e áudio">
        <Slider label="Limiar (dB)" value={sdb} min={-70} max={-10} step={1} onChange={setSdb} def={-40} />
        <Slider label="Duração mín. (s)" value={smin} min={0.1} max={3} step={0.1} onChange={setSmin} def={0.5} />
        <div className="flex flex-wrap gap-1.5 pt-1">
          <Btn variant="solid" disabled={!one} onClick={() => A.removeSilence(clip!.id, sdb, smin)} title="Corta os trechos silenciosos do clipe e fecha os espaços na mesma faixa">
            Remover silêncio
          </Btn>
          <Btn variant="solid" disabled={!one} onClick={() => A.normalizeClip(clip!.id)} title="Ajusta o ganho para pico de -1 dBFS">
            Normalizar volume
          </Btn>
          <Btn variant="solid" disabled={!one || clip!.type !== "video"} onClick={() => A.detachAudio(clip!.id)}>
            Separar áudio
          </Btn>
        </div>
        <p className="mt-2 text-[10.5px] text-mut">A análise usa a forma de onda decodificada do arquivo (50 amostras/s).</p>
      </Section>
      <Section title="Detecção de cenas">
        <Slider label="Sensibilidade" value={scene} min={0.05} max={0.5} step={0.01} onChange={setScene} def={0.18} title="Menor = mais cortes detectados" />
        <div className="flex gap-1.5 pt-1">
          <Btn variant="solid" disabled={!one || clip!.type !== "video"} onClick={() => void A.sceneDetect(clip!.id, scene, false)}>
            Marcar cenas
          </Btn>
          <Btn variant="solid" disabled={!one || clip!.type !== "video"} onClick={() => void A.sceneDetect(clip!.id, scene, true)}>
            Dividir nas cenas
          </Btn>
        </div>
        <p className="mt-2 text-[10.5px] text-mut">Compara quadros amostrados do vídeo (diferença média de pixels). Executa localmente, sem IA nem serviços externos.</p>
      </Section>
      <Section title="Imagem">
        <div className="flex flex-wrap gap-1.5">
          <Btn variant="solid" disabled={!one} onClick={() => A.autoColor(clip!.id)}>
            Correção de cor automática
          </Btn>
          <Btn variant="solid" disabled={!one || clip!.type !== "video"} onClick={() => void A.freezeFrame(clip!.id)} title="Divide o clipe no cursor e insere 3 s do quadro atual">
            Congelar quadro
          </Btn>
        </div>
      </Section>
      <Section title="Não disponível nesta versão" open={false}>
        <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-mut">
          <li>Edição multicâmera</li>
          <li>Rastreamento de movimento / objetos</li>
          <li>Estabilização de vídeo</li>
          <li>Redução de ruído de imagem</li>
          <li>Reverter vídeo e Speed Ramping</li>
          <li>Proxy e pré-renderização</li>
          <li>Legendas automáticas / transcrição (exigem modelo de voz)</li>
          <li>Alteração de tom independente da velocidade</li>
          <li>Ajuste HSL por faixa de cor</li>
        </ul>
        <p className="mt-2 text-[10.5px] text-mut">Estes recursos não foram implementados para não simular funcionalidades que não existem.</p>
      </Section>
    </div>
  );
}
