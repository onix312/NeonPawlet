export function loadJsonState(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function saveJsonState(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removeJsonState(key) {
  try {
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function downloadJsonFile(filename, data) {
  const payload = JSON.stringify(data, null, 2);
  const blob = new Blob([payload], { type: "application/json" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();

  URL.revokeObjectURL(url);
}

export function readJsonFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error("Файл не выбран."));
      return;
    }

    const reader = new FileReader();

    reader.onerror = () => {
      reject(new Error("Не удалось прочитать файл."));
    };

    reader.onload = () => {
      try {
        const result = JSON.parse(String(reader.result || ""));
        resolve(result);
      } catch {
        reject(new Error("Файл не является корректным JSON."));
      }
    };

    reader.readAsText(file, "utf-8");
  });
}