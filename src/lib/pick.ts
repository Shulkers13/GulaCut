export function pickFiles(accept: string, multiple: boolean, cb: (files: File[]) => void) {
  const i = document.createElement("input");
  i.type = "file";
  i.accept = accept;
  i.multiple = multiple;
  i.style.display = "none";
  i.onchange = () => {
    const f = Array.from(i.files || []);
    i.remove();
    if (f.length) cb(f);
  };
  document.body.appendChild(i);
  i.click();
}
