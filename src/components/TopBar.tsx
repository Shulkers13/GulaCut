import { useEffect, useRef, useState } from "react";
import { Clapperboard, Download, Keyboard, Languages, Moon, Search, Sun } from "lucide-react";
import { useStore } from "../store";
import * as A from "../actions";
import { COMMANDS, binding } from "../shortcuts";
import { engine } from "../engine/engine";
import { pickFiles } from "../lib/pick";
import { ACCEPT } from "../engine/media";
import { useT } from "../lib/i18n";
import { Btn, Select } from "./ui";

interface MI {
  label: string;
  cmd?: string;
  run?: () => void;
  sep?: boolean;
  disabled?: boolean;
}

function Menu({ label, items }: { label: string; items: MI[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const t = useT();
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", h);
    return () => window.removeEventListener("mousedown", h);
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(!open)} className={`rounded px-2.5 py-1 text-[12.5px] hover:bg-bg3 ${open ? "bg-bg3" : ""}`}>
        {t(label)}
      </button>
      {open && (
        <div className="pop absolute left-0 top-full z-50 mt-1 min-w-[250px] rounded-lg border border-line bg-bg1 py-1 shadow-2xl">
          {items.map((it, i) =>
            it.sep ? (
              <div key={i} className="my-1 border-t border-line" />
            ) : (
              <button
                key={i}
                disabled={it.disabled}
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[12.5px] hover:bg-acc/20 disabled:opacity-40"
                onClick={() => {
                  setOpen(false);
                  const c = it.cmd ? COMMANDS.find((x) => x.id === it.cmd) : undefined;
                  (it.run ?? c?.run)?.();
                }}
              >
                <span>{t(it.label)}</span>
                <span className="ml-6 font-mono text-[10.5px] text-mut">{it.cmd ? binding(COMMANDS.find((x) => x.id === it.cmd)!) : ""}</span>
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

export function TopBar() {
  const t = useT();
  const theme = useStore((s) => s.theme);
  const lang = useStore((s) => s.lang);
  const name = useStore((s) => s.project.name);
  const dirty = useStore((s) => s.dirty);
  const ws = useStore((s) => s.workspace);
  const swap = useStore((s) => s.layout.swap);
  const hasSel = useStore((s) => s.selection.length > 0);
  useStore((s) => s.shortcuts);

  return (
    <div className="flex h-11 shrink-0 items-center gap-1 border-b border-line bg-bg1 px-3">
      <div className="mr-2 flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-acc to-acc2 text-white">
          <Clapperboard size={15} />
        </span>
        <span className="text-[13.5px] font-semibold tracking-tight">Gula Cut</span>
      </div>
      <Menu
        label="Arquivo"
        items={[
          { label: "Novo projeto…", run: () => A.openDialog("new") },
          { label: "Abrir projeto…", cmd: "open" },
          { sep: true, label: "" },
          { label: "Salvar", cmd: "save" },
          { label: "Salvar como…", cmd: "saveas" },
          { label: "Histórico de versões", run: () => A.openDialog("versions") },
          { sep: true, label: "" },
          { label: "Importar mídia…", cmd: "import" },
          { label: "Importar legendas (SRT/VTT)…", run: () => pickFiles(".srt,.vtt", false, (f) => void A.importSubtitles(f[0])) },
          { label: "Importar tudo (mídia, legendas, LUT)…", run: () => pickFiles(ACCEPT, true, (f) => void A.importFiles(f)) },
          { sep: true, label: "" },
          { label: "Configurações do projeto", run: () => A.openDialog("settings") },
          { label: "Exportar…", cmd: "export" },
        ]}
      />
      <Menu
        label="Editar"
        items={[
          { label: "Desfazer", cmd: "undo" },
          { label: "Refazer", cmd: "redo" },
          { sep: true, label: "" },
          { label: "Recortar", cmd: "cut", disabled: !hasSel },
          { label: "Copiar", cmd: "copy", disabled: !hasSel },
          { label: "Colar", cmd: "paste" },
          { label: "Duplicar", cmd: "dup", disabled: !hasSel },
          { label: "Excluir", cmd: "delete", disabled: !hasSel },
          { label: "Ripple Delete", cmd: "rdelete", disabled: !hasSel },
          { sep: true, label: "" },
          { label: "Selecionar tudo", cmd: "selall" },
          { label: "Agrupar", cmd: "group" },
          { label: "Desagrupar", cmd: "ungroup" },
          { label: "Dividir no cursor", cmd: "split" },
        ]}
      />
      <Menu
        label="Exibir"
        items={[
          ...Object.keys(A.WORKSPACES).map((w) => ({ label: `Espaço de trabalho: ${w}`, run: () => A.setWorkspace(w) })),
          { sep: true, label: "" },
          { label: swap ? "Painéis na ordem original" : "Inverter painéis laterais", run: () => A.setLayout({ swap: !swap }) },
          { label: "Restaurar layout original", run: A.resetLayout },
          { sep: true, label: "" },
          { label: "Comparar antes/depois", cmd: "compare" },
          { label: "Alternar snap magnético", cmd: "snap" },
          { label: "Alternar modo Ripple", cmd: "ripple" },
        ]}
      />
      <Menu
        label="Ajuda"
        items={[
          { label: "Tutorial", run: () => A.openDialog("tutorial") },
          { label: "Atalhos de teclado", cmd: "help" },
          { label: "Buscar ferramentas…", cmd: "palette" },
          { sep: true, label: "" },
          { label: "Sobre", run: () => A.openDialog("about") },
        ]}
      />

      <div className="mx-3 flex min-w-0 flex-1 items-center justify-center">
        <button className="truncate rounded px-2 py-1 text-[12px] text-mut hover:bg-bg3 hover:text-fg" onClick={() => A.openDialog("settings")} title="Configurações do projeto">
          {name}
          {dirty ? " •" : ""}
        </button>
      </div>

      <Select
        value={ws}
        onChange={A.setWorkspace}
        title={t("Espaço de trabalho")}
        options={Object.keys(A.WORKSPACES).map((w) => ({ value: w, label: t(w) }))}
      />
      <Btn onClick={() => A.openDialog("palette")} title="Buscar ferramentas (Ctrl+K)">
        <Search size={15} />
      </Btn>
      <Btn onClick={() => A.openDialog("shortcuts")} title="Atalhos de teclado (F1)">
        <Keyboard size={15} />
      </Btn>
      <Btn onClick={() => A.setLang(lang === "pt" ? "en" : "pt")} title="Idioma / Language">
        <Languages size={15} /> {lang.toUpperCase()}
      </Btn>
      <Btn onClick={() => A.setTheme(theme === "dark" ? "light" : "dark")} title="Alternar tema claro/escuro">
        {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
      </Btn>
      <Btn
        variant="primary"
        className="ml-1 px-3 py-1.5"
        onClick={() => {
          engine.pause();
          A.openDialog("export");
        }}
        title="Exportar (Ctrl+E)"
      >
        <Download size={14} /> {t("Exportar")}
      </Btn>
    </div>
  );
}
