export async function loadPartial(selector, url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`No se pudo cargar ${url}`);
    document.querySelector(selector).innerHTML = await res.text();
}

export async function loadConfig(url) {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error("No se pudo cargar config.json");
    return res.json();
}

// Guarda sesión si existe backend; si no, ignora errores.
export async function saveSession(url, payload) {
    try {
        const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
        });
        return res.ok;
    } catch {
        return false;
    }
}
