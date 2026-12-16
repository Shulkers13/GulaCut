import { useEffect, useRef, useState } from "react";
import { AudioLines, Blend, Captions, Diamond, Film, Loader2, Palette, SlidersHorizontal, Sparkles, Type, Wrench, History as HistoryIcon, Layers } from "lucide-react";
import { getState, setState, useStore, type LeftTab, type RightTab } from "./store";
import * as A from "./actions";
import { installShortcuts } from "./shortcuts";
import { TopBar } from "./components/TopBar";
import { Library } from "./components/Library";
import { EffectsBrowser, SubtitlesPanel, TextPanel, ToolsPanel, TransitionsBrowser } from "./components/LeftPanels";
import { Preview } from "./components/Preview";
import { Timeline } from "./components/Timeline";
import { Inspector } from "./components/Inspector";
import { ColorPanel } from "./components/ColorPanel";
import { ExportDialog } from "./components/ExportDialog";
import { AboutDialog, CommandPalette, NewProjectDialog, RecoverDialog, SettingsDialog, ShortcutsDialog, Tutorial, VersionsDialog } from "./components/Dialogs";
import { Tabs } from "./components/ui";
import { useT } from "./lib/i18n";
import { cn } from "./utils/cn";

function Resizer({ dir, onDrag }: { dir: "v" | "h"; onDrag: (delta: number) => void }) {
  const start = useRef(0);
  return (
    <div
      className={cn("z-20 shrink-0 bg-line transition-colors hover:bg-acc", dir === "v" ? "w-[3px] cursor-col-resize" : "h-[3px] cursor-row-resize")}
      onPointerDown={(e) => {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        start.current = dir === "v" ? e.clientX : e.clientY;
      }}
      onPointerMove={(e) => {
        if (e.buttons !== 1) return;
        const cur = dir === "v" ? e.clientX : e.clientY;
        onDrag(cur - start.current);
        start.current = cur;
      }}
      title="Arraste para redimensionar"
    />
  );
}

export default function App() {
  const t = useT();
  const theme = useStore((s) => s.theme);
  const layout = useStore((s) => s.layout);
  const leftTab = useStore((s) => s.leftTab);
  const rightTab = useStore((s) => s.rightTab);
  const dialog = useStore((s) => s.dialog);
  const toast = useStore((s) => s.toast);
  const busy = useStore((s) => s.busy);
  const progress = useStore((s) => s.progress);
  const [dragging, setDragging] = useState(false);
  const dragCount = useRef(0);

  useEffect(() => {
    document.documentElement.classList.toggle("light", theme === "light");
  }, [theme]);

  useEffect(() => {
    document.title = "Gula Cut — Editor de Vídeo";
    const off = installShortcuts();
    let n = 0;
    const iv = setInterval(() => {
      A.autosave();
      if (getState().dirty && ++n % 20 === 0) A.pushVersion("Salvamento automático");
    }, 15000);
    const bu = (e: BeforeUnloadEvent) => {
      if (getState().dirty) {
        A.autosave();
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", bu);
    if (A.hasRecovery()) setState({ dialog: "recover" });
    else if (!localStorage.getItem("cf:tutorialDone")) setState({ dialog: "tutorial" });
    return () => {
      off();
      clearInterval(iv);
      window.removeEventListener("beforeunload", bu);
    };
  }, []);

  const left: { id: LeftTab; label: string; icon: React.ReactNode }[] = [
    { id: "media", label: t("Mídia"), icon: <Film size={13} /> },
    { id: "effects", label: t("Efeitos"), icon: <Sparkles size={13} /> },
    { id: "transitions", label: t("Transições"), icon: <Blend size={13} /> },
    { id: "text", label: t("Texto"), icon: <Type size={13} /> },
    { id: "subs", label: t("Legendas"), icon: <Captions size={13} /> },
    { id: "tools", label: t("Ferramentas"), icon: <Wrench size={13} /> },
  ];
  const right: { id: RightTab; label: string; icon: React.ReactNode }[] = [
    { id: "props", label: t("Propriedades"), icon: <SlidersHorizontal size={13} /> },
    { id: "color", label: t("Cor"), icon: <Palette size={13} /> },
    { id: "audio", label: t("Áudio"), icon: <AudioLines size={13} /> },
    { id: "fx", label: t("Efeitos"), icon: <Sparkles size={13} /> },
    { id: "anim", label: t("Animação"), icon: <Diamond size={13} /> },
    { id: "mixer", label: t("Mixer"), icon: <Layers size={13} /> },
    { id: "history", label: t("Histórico"), icon: <HistoryIcon size={13} /> },
  ];

  const onDragEnter = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    dragCount.current++;
    setDragging(true);
  };
  const onDragLeave = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    if (--dragCount.current <= 0) {
      dragCount.current = 0;
      setDragging(false);
    }
  };

  const sw = layout.swap;
  const leftPanel = (
    <div className="flex min-h-0 shrink-0 flex-col bg-bg1" style={{ width: layout.left }}>
      <Tabs tabs={left} value={leftTab} onChange={(v) => setState({ leftTab: v })} />
      <div className="min-h-0 flex-1">
        {leftTab === "media" && <Library />}
        {leftTab === "effects" && <EffectsBrowser />}
        {leftTab === "transitions" && <TransitionsBrowser />}
        {leftTab === "text" && <TextPanel />}
        {leftTab === "subs" && <SubtitlesPanel />}
        {leftTab === "tools" && <ToolsPanel />}
      </div>
    </div>
  );
  const rightPanel = (
    <div className="flex min-h-0 shrink-0 flex-col bg-bg1" style={{ width: layout.right }}>
      <Tabs tabs={right} value={rightTab} onChange={(v) => setState({ rightTab: v })} />
      <div className="min-h-0 flex-1">{rightTab === "color" ? <div className="h-full overflow-auto"><ColorPanel /></div> : <Inspector tab={rightTab} />}</div>
    </div>
  );

  return (
    <div
      className="flex h-full flex-col bg-bg0 text-fg"
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={(e) => {
        dragCount.current = 0;
        setDragging(false);
        if (e.dataTransfer.files.length) {
          e.preventDefault();
          void A.importFiles(Array.from(e.dataTransfer.files));
        }
      }}
    >
      <TopBar />
      <div className="flex min-h-0 flex-1 flex-col">
        <div className={cn("flex min-h-0 flex-1", sw && "flex-row-reverse")}>
          {leftPanel}
          <Resizer dir="v" onDrag={(d) => A.setLayout({ left: Math.max(220, Math.min(560, layout.left + (sw ? -d : d))) })} />
          <div className="min-w-[280px] flex-1 overflow-hidden">
            <Preview />
          </div>
          <Resizer dir="v" onDrag={(d) => A.setLayout({ right: Math.max(260, Math.min(620, getState().layout.right + (sw ? d : -d))) })} />
          {rightPanel}
        </div>
        <Resizer dir="h" onDrag={(d) => A.setLayout({ timeline: Math.max(150, Math.min(window.innerHeight - 260, getState().layout.timeline - d)) })} />
        <div className="shrink-0 overflow-hidden" style={{ height: layout.timeline }}>
          <Timeline />
        </div>
      </div>

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center bg-acc/20 backdrop-blur-[2px]">
          <div className="rounded-2xl border-2 border-dashed border-acc bg-bg1/90 px-10 py-8 text-[15px] font-medium">Solte os arquivos para importar</div>
        </div>
      )}

      {busy && (
        <div className="fixed bottom-4 right-4 z-[70] w-64 rounded-lg border border-line bg-bg1 p-3 shadow-2xl">
          <div className="mb-1.5 flex items-center gap-2 text-[12px]">
            <Loader2 className="animate-spin text-acc" size={14} /> {busy}
          </div>
          <div className="h-1.5 overflow-hidden rounded bg-bg3">
            <div className="h-full bg-acc transition-all" style={{ width: `${Math.max(5, progress * 100)}%` }} />
          </div>
        </div>
      )}

      {toast && (
        <div
          key={toast.id}
          className={cn(
            "pop fixed bottom-6 left-1/2 z-[80] flex max-w-[640px] -translate-x-1/2 items-center gap-2 rounded-lg border px-4 py-2.5 text-[12.5px] shadow-2xl",
            toast.kind === "error" ? "border-bad/50 bg-bg1 text-bad" : toast.kind === "ok" ? "border-ok/50 bg-bg1 text-ok" : "border-line bg-bg1 text-fg",
          )}
        >
          
          {toast.msg}
        </div>
      )}

      {dialog === "export" && <ExportDialog onClose={() => setState({ dialog: null })} />}
      {dialog === "shortcuts" && <ShortcutsDialog onClose={() => setState({ dialog: null })} />}
      {dialog === "tutorial" && <Tutorial onClose={() => setState({ dialog: null })} />}
      {dialog === "palette" && <CommandPalette onClose={() => setState({ dialog: null })} />}
      {dialog === "new" && <NewProjectDialog onClose={() => setState({ dialog: null })} />}
      {dialog === "settings" && <SettingsDialog onClose={() => setState({ dialog: null })} />}
      {dialog === "versions" && <VersionsDialog onClose={() => setState({ dialog: null })} />}
      {dialog === "recover" && (
        <RecoverDialog
          onClose={() => {
            localStorage.removeItem("cf:autosave");
            setState({ dialog: localStorage.getItem("cf:tutorialDone") ? null : "tutorial" });
          }}
        />
      )}
      {dialog === "about" && <AboutDialog onClose={() => setState({ dialog: null })} />}
    </div>
  );
}
