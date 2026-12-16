import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { getState, setState, useStore, type LeftTab, type RightTab } from "../store";
import * as A from "../actions";
import { COMMANDS, binding, capture, comboFromEvent } from "../shortcuts";
import { PROJECT_TEMPLATES } from "../lib/defaults";
import { EFFECTS, TRANSITIONS } from "../engine/catalog";
import { Btn, Modal, NumField, Row, Select, TextField } from "./ui";
import { cn } from "../utils/cn";

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const shortcuts = useStore((s) => s.shortcuts);
  const [editing, setEditing] = useState<string | null>(null);
  useEffect(() => {
    if (!editing) return;
    capture.active = true;
    const h = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setEditing(null);
        return;
      }
      const combo = comboFromEvent(e);
      if (!combo) return;
      const conflict = COMMANDS.find((c) => c.id !== editing && binding(c) === combo);
      if (conflict) {
        A.toast(`"${combo}" já é usado por "${conflict.label}". Reatribua aquele primeiro.`, "error");
        return;
      }
      A.setShortcutMap({ ...getState().shortcuts, [editing]: combo });
      setEditing(null);
    };
    window.addEventListener("keydown", h, true);
    return () => {
      capture.active = false;
      window.removeEventListener("keydown", h, true);
    };
  }, [editing]);
  const cats = [...new Set(COMMANDS.map((c) => c.cat))];
  void shortcuts;
  return (
    <Modal title="Atalhos de teclado" onClose={onClose} width={640}>
      <div className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <p className="text-[11.5px] text-mut">Clique em um atalho para reatribuí-lo e pressione a nova combinação (Esc cancela).</p>
          <Btn variant="solid" onClick={() => A.setShortcutMap({})}>
            Restaurar padrões
          </Btn>
        </div>
        {cats.map((cat) => (
          <div key={cat} className="mb-3">
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-mut">{cat}</div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-0.5">
              {COMMANDS.filter((c) => c.cat === cat).map((c) => (
                <div key={c.id} className="flex items-center justify-between rounded px-1 py-0.5 hover:bg-bg2">
                  <span className="text-[12px]">{c.label}</span>
                  <button
                    onClick={() => setEditing(c.id)}
                    className={cn("min-w-[70px] rounded border px-2 py-0.5 font-mono text-[11px]", editing === c.id ? "border-acc bg-acc/20 text-acc" : "border-line bg-bg2 hover:border-acc")}
                  >
                    {editing === c.id ? "Pressione…" : binding(c)}
                  </button>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}

const STEPS = [
  { t: "Bem-vindo ao Gula Cut", d: "Um editor de vídeo que roda direto no navegador: a Timeline controla a pré-visualização e a exportação. Este rápido tour mostra o essencial." },
  { t: "1. Importe suas mídias", d: "Use o botão Importar (Ctrl+I) ou arraste vídeos, imagens, áudios, legendas .srt e LUTs .cube para a janela. Dê duplo clique em uma mídia para colocá-la na Timeline." },
  { t: "2. Edite na Timeline", d: "Arraste clipes para movê-los, puxe as bordas para aparar, S divide no cursor, Delete exclui, Shift+Delete faz Ripple Delete. O snap magnético alinha bordas, marcadores e cursor." },
  { t: "3. Efeitos, cor e transições", d: "Aplique efeitos e transições pelos painéis à esquerda (ou arrastando sobre o clipe). Ajuste cores, curvas e LUTs na aba Cor. Use ◆ nos controles para animar com keyframes." },
  { t: "4. Texto e legendas", d: "Na aba Texto adicione títulos, terços inferiores, formas e emojis. Em Legendas importe/crie/exporte arquivos SRT." },
  { t: "5. Exporte", d: "Ctrl+E abre a exportação: resolução, FPS, codec, bitrate, trecho, lote, áudio ou imagem. O arquivo é gerado de verdade a partir do projeto. Ctrl+K busca qualquer comando." },
];

export function Tutorial({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0);
  const s = STEPS[i];
  const close = () => {
    localStorage.setItem("cf:tutorialDone", "1");
    onClose();
  };
  return (
    <Modal title="Tutorial" onClose={close} width={520}>
      <div className="p-5">
        <div className="mb-1 text-[11px] text-mut">
          Passo {i + 1} de {STEPS.length}
        </div>
        <h3 className="mb-2 text-[17px] font-semibold">{s.t}</h3>
        <p className="min-h-[72px] text-[13px] leading-relaxed text-mut">{s.d}</p>
        <div className="mt-4 flex items-center justify-between">
          <div className="flex gap-1">
            {STEPS.map((_, k) => (
              <span key={k} className={cn("h-1.5 w-6 rounded", k <= i ? "bg-acc" : "bg-bg3")} />
            ))}
          </div>
          <div className="flex gap-2">
            <Btn variant="ghost" onClick={close}>
              Pular
            </Btn>
            {i > 0 && (
              <Btn variant="solid" onClick={() => setI(i - 1)}>
                Voltar
              </Btn>
            )}
            <Btn variant="primary" onClick={() => (i < STEPS.length - 1 ? setI(i + 1) : close())}>
              {i < STEPS.length - 1 ? "Próximo" : "Começar"}
            </Btn>
          </div>
        </div>
      </div>
    </Modal>
  );
}

interface Item {
  label: string;
  hint: string;
  run: () => void;
}

export function CommandPalette({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const items = useMemo<Item[]>(() => {
    const l: Item[] = COMMANDS.map((c) => ({ label: c.label, hint: binding(c), run: c.run }));
    for (const e of EFFECTS) l.push({ label: `Aplicar efeito: ${e.name}`, hint: e.cat, run: () => A.addEffect(e.id) });
    for (const t of TRANSITIONS) {
      l.push({ label: `Transição de entrada: ${t.name}`, hint: t.cat, run: () => A.applyTransition(t.id, "in") });
      l.push({ label: `Transição de saída: ${t.name}`, hint: t.cat, run: () => A.applyTransition(t.id, "out") });
    }
    for (const w of Object.keys(A.WORKSPACES)) l.push({ label: `Espaço de trabalho: ${w}`, hint: "Layout", run: () => A.setWorkspace(w) });
    const lt: [LeftTab, string][] = [["media", "Mídia"], ["effects", "Efeitos"], ["transitions", "Transições"], ["text", "Texto"], ["subs", "Legendas"], ["tools", "Ferramentas"]];
    const rt: [RightTab, string][] = [["props", "Propriedades"], ["color", "Cor"], ["audio", "Áudio"], ["fx", "Efeitos aplicados"], ["anim", "Animação / Keyframes"], ["mixer", "Mixer"], ["history", "Histórico"]];
    for (const [k, n] of lt) l.push({ label: `Abrir painel: ${n}`, hint: "Painel", run: () => setState({ leftTab: k }) });
    for (const [k, n] of rt) l.push({ label: `Abrir painel: ${n}`, hint: "Painel", run: () => setState({ rightTab: k }) });
    l.push({ label: "Alternar tema claro/escuro", hint: "Tema", run: () => A.setTheme(getState().theme === "dark" ? "light" : "dark") });
    l.push({ label: "Restaurar layout original", hint: "Layout", run: () => A.resetLayout() });
    l.push({ label: "Histórico de versões do projeto", hint: "Projeto", run: () => A.openDialog("versions") });
    l.push({ label: "Configurações do projeto", hint: "Projeto", run: () => A.openDialog("settings") });
    l.push({ label: "Novo projeto (modelos)", hint: "Projeto", run: () => A.openDialog("new") });
    l.push({ label: "Importar legendas (SRT/VTT)", hint: "Legendas", run: () => setState({ leftTab: "subs" }) });
    l.push({ label: "Remover silêncio / detectar cenas", hint: "Ferramentas", run: () => setState({ leftTab: "tools" }) });
    return l;
  }, []);
  const res = items.filter((i) => i.label.toLowerCase().includes(q.toLowerCase())).slice(0, 40);
  const go = (it?: Item) => {
    if (!it) return;
    onClose();
    setTimeout(it.run, 0);
  };
  return (
    <Modal title="Buscar ferramentas e comandos" onClose={onClose} width={560}>
      <div className="p-3">
        <div className="flex items-center gap-2 rounded border border-line bg-bg2 px-2 focus-within:border-acc">
          <Search size={14} className="text-mut" />
          <input
            ref={ref}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") setIdx((i) => Math.min(res.length - 1, i + 1));
              else if (e.key === "ArrowUp") setIdx((i) => Math.max(0, i - 1));
              else if (e.key === "Enter") go(res[idx]);
            }}
            placeholder="Digite: dividir, glitch, exportar, cor…"
            className="w-full bg-transparent py-2 text-[13px] outline-none"
          />
        </div>
        <div className="mt-2 max-h-[50vh] overflow-auto">
          {res.map((it, i) => (
            <button key={i} onMouseEnter={() => setIdx(i)} onClick={() => go(it)} className={cn("flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[12.5px]", i === idx ? "bg-acc/20" : "hover:bg-bg2")}>
              <span>{it.label}</span>
              <span className="font-mono text-[10.5px] text-mut">{it.hint}</span>
            </button>
          ))}
          {!res.length && <div className="p-4 text-center text-[12px] text-mut">Nada encontrado.</div>}
        </div>
      </div>
    </Modal>
  );
}

export function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("Novo projeto");
  const [tpl, setTpl] = useState(PROJECT_TEMPLATES[0].id);
  const t = PROJECT_TEMPLATES.find((x) => x.id === tpl)!;
  return (
    <Modal title="Novo projeto" onClose={onClose} width={480}>
      <div className="space-y-3 p-4">
        <Row label="Nome">
          <TextField value={name} onChange={setName} className="flex-1" />
        </Row>
        <div className="space-y-1">
          {PROJECT_TEMPLATES.map((p) => (
            <button key={p.id} onClick={() => setTpl(p.id)} className={cn("block w-full rounded border px-3 py-2 text-left text-[12.5px]", tpl === p.id ? "border-acc bg-acc/15" : "border-line bg-bg2 hover:border-mut")}>
              {p.name}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-mut">Criar um novo projeto fecha o atual e limpa a biblioteca de mídias.</p>
        <div className="flex justify-end gap-2">
          <Btn variant="solid" onClick={onClose}>
            Cancelar
          </Btn>
          <Btn variant="primary" onClick={() => A.newProjectFromTemplate(t.w, t.h, t.fps, name)}>
            Criar projeto
          </Btn>
        </div>
      </div>
    </Modal>
  );
}

const ASPECTS: { l: string; w: number; h: number }[] = [
  { l: "16:9", w: 1920, h: 1080 },
  { l: "9:16", w: 1080, h: 1920 },
  { l: "1:1", w: 1080, h: 1080 },
  { l: "4:3", w: 1440, h: 1080 },
  { l: "21:9", w: 2560, h: 1080 },
];

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const p = useStore((s) => s.project);
  const lang = useStore((s) => s.lang);
  const theme = useStore((s) => s.theme);
  return (
    <Modal title="Configurações do projeto" onClose={onClose} width={520}>
      <div className="space-y-2 p-4">
        <Row label="Nome">
          <TextField value={p.name} onChange={(v) => A.setProjectSettings({ name: v })} className="flex-1" />
        </Row>
        <Row label="Proporção">
          <div className="flex flex-wrap gap-1">
            {ASPECTS.map((a) => (
              <Btn key={a.l} variant="solid" active={p.width / p.height === a.w / a.h} onClick={() => A.setProjectSettings({ width: a.w, height: a.h })}>
                {a.l}
              </Btn>
            ))}
          </div>
        </Row>
        <Row label="Resolução">
          <NumField value={p.width} step={2} min={64} max={7680} onChange={(v) => A.setProjectSettings({ width: Math.round(v) })} className="w-20" />
          <span>×</span>
          <NumField value={p.height} step={2} min={64} max={4320} onChange={(v) => A.setProjectSettings({ height: Math.round(v) })} className="w-20" />
        </Row>
        <Row label="Taxa de quadros">
          <Select value={p.fps} onChange={(v) => A.setProjectSettings({ fps: v })} options={[24, 25, 30, 50, 60].map((f) => ({ value: f, label: `${f} FPS` }))} />
        </Row>
        <Row label="Cor de fundo">
          <input type="color" value={p.background} onChange={(e) => A.setProjectSettings({ background: e.target.value })} />
        </Row>
        <hr className="border-line" />
        <Row label="Idioma">
          <Select value={lang} onChange={A.setLang} options={[{ value: "pt", label: "Português (Brasil)" }, { value: "en", label: "English (parcial)" }]} />
        </Row>
        <Row label="Tema">
          <Select value={theme} onChange={A.setTheme} options={[{ value: "dark", label: "Escuro" }, { value: "light", label: "Claro" }]} />
        </Row>
        <p className="text-[11px] text-mut">As configurações são salvas dentro do arquivo do projeto. Alterar a resolução muda a proporção da composição; o conteúdo é reenquadrado automaticamente.</p>
      </div>
    </Modal>
  );
}

export function VersionsDialog({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState(A.getVersions());
  return (
    <Modal title="Histórico de versões" onClose={onClose} width={520}>
      <div className="space-y-2 p-4">
        <div className="flex items-center justify-between">
          <p className="text-[11.5px] text-mut">Uma versão é criada a cada salvamento. Guardamos as 8 mais recentes neste navegador.</p>
          <Btn
            variant="solid"
            onClick={() => {
              A.pushVersion("Versão manual");
              setList(A.getVersions());
            }}
          >
            Criar versão agora
          </Btn>
        </div>
        {list.length === 0 && <p className="py-6 text-center text-[12px] text-mut">Nenhuma versão salva ainda.</p>}
        {list.map((v) => (
          <div key={v.ts} className="flex items-center justify-between rounded border border-line bg-bg2 px-3 py-2">
            <div>
              <div className="text-[12.5px]">{v.label}</div>
              <div className="text-[10.5px] text-mut">{new Date(v.ts).toLocaleString()}</div>
            </div>
            <Btn
              variant="solid"
              onClick={() => {
                if (!A.confirmDiscard()) return;
                try {
                  A.loadProjectJson(v.json, "versão");
                  setState({ dirty: true });
                  onClose();
                } catch (e) {
                  A.toast((e as Error).message, "error");
                }
              }}
            >
              Restaurar
            </Btn>
          </div>
        ))}
      </div>
    </Modal>
  );
}

export function RecoverDialog({ onClose }: { onClose: () => void }) {
  const at = Number(localStorage.getItem("cf:autosaveAt") || 0);
  return (
    <Modal title="Recuperação de projeto" onClose={onClose} width={460}>
      <div className="space-y-3 p-4">
        <p className="text-[13px]">Foi encontrado um projeto salvo automaticamente{at ? ` em ${new Date(at).toLocaleString()}` : ""}. Deseja recuperá-lo?</p>
        <p className="text-[11px] text-mut">As mídias precisarão ser importadas novamente (serão reconectadas pelo nome do arquivo).</p>
        <div className="flex justify-end gap-2">
          <Btn variant="solid" onClick={onClose}>
            Descartar
          </Btn>
          <Btn variant="primary" onClick={() => A.recoverAutosave()}>
            Recuperar projeto
          </Btn>
        </div>
      </div>
    </Modal>
  );
}

export function AboutDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Sobre o Gula Cut" onClose={onClose} width={560}>
      <div className="space-y-3 p-5 text-[12.5px] leading-relaxed">
        <p>
          Gula Cut é um editor de vídeo para desktop empacotado com Tauri. A camada de aplicativo desktop é escrita em Rust e a interface utiliza React + TypeScript. A pré-visualização e a exportação atuais usam Canvas 2D, Web Audio e MediaRecorder do WebView2; os arquivos são processados localmente.
        </p>
        <p className="text-mut">
          Observação técnica: o empacotamento em Tauri permite gerar um instalador .exe, mas não reescreve o motor de edição em Rust nem adiciona FFmpeg. Os formatos disponíveis dependem dos codecs suportados pelo WebView2 do Windows.
        </p>
        <p className="text-mut">Recursos não implementados: multicâmera, rastreamento de movimento, estabilização, redução de ruído de imagem, reverter vídeo, speed ramping, proxy, legendas automáticas por voz e HSL por faixa de cor.</p>
      </div>
    </Modal>
  );
}
