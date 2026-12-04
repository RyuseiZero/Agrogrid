
const SUPABASE_URL = "https://weinafafjabyzsjwrmly.supabase.co/";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndlaW5hZmFmamFieXpzandybWx5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxNDA5MzIsImV4cCI6MjExMTcxNjkzMn0.27oimNYkVWpr8JI7KKeyyIQ0u7hOVxK2_kerhww5Mas";

const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let usuarioActual = null;

// cuando carga
window.onload = async function() {
    const respuesta = await supabaseClient.auth.getSession();
    const sesion = respuesta.data.session;

    if (sesion == null) {
        document.getElementById("lock-historial").style.display = "block";
        document.getElementById("content-historial").style.display = "none";
        return;
    }

    usuarioActual = sesion.user;
    document.getElementById("lock-historial").style.display = "none";
    document.getElementById("content-historial").style.display = "block";

    await cargarTodosLosHistoriales();
};

function irAPagina(nombreArchivo) {
    window.location.href = nombreArchivo;
}

// carga los historiales
async function cargarTodosLosHistoriales() {
    await cargarHistorialRiego();
    await cargarHistorialLluvias();
}

// consulta y escribe el historial de riego
async function cargarHistorialRiego() {
    const cuerpoTabla = document.getElementById("tabla-historial-riego");

    const consulta = await supabaseClient
        .from("historial_riego")
        .select("*")
        .eq("user_id", usuarioActual.id)
        .order("fecha", { ascending: false });

    if (consulta.error != null) {
        cuerpoTabla.innerHTML = "<tr><td colspan='3'>Error al cargar historial: " + consulta.error.message + "</td></tr>";
        return;
    }

    const listaRiegos = consulta.data;

    if (listaRiegos.length == 0) {
        cuerpoTabla.innerHTML = "<tr><td colspan='3'>Todavía no marcaste ninguna zona como regada.</td></tr>";
        return;
    }

    cuerpoTabla.innerHTML = "";

    for (let i = 0; i < listaRiegos.length; i++) {
        let registro = listaRiegos[i];
        let fechaLimpia = formatearFecha(registro.fecha);

        let fila = document.createElement("tr");
        fila.innerHTML = 
            "<td>" + fechaLimpia + "</td>" +
            "<td><b>" + registro.zona_codigo + "</b></td>" +
            "<td>" + registro.detalle + "</td>";

        cuerpoTabla.appendChild(fila);
    }
}

// consulta y escribe el historial de lluvias
async function cargarHistorialLluvias() {
    const cuerpoTabla = document.getElementById("tabla-historial-lluvias");

    const consulta = await supabaseClient
        .from("lluvias")
        .select("*")
        .eq("user_id", usuarioActual.id)
        .order("fecha", { ascending: false });

    if (consulta.error != null) {
        cuerpoTabla.innerHTML = "<tr><td colspan='3'>Error al cargar lluvias: " + consulta.error.message + "</td></tr>";
        return;
    }

    const listaLluvias = consulta.data;

    if (listaLluvias.length == 0) {
        cuerpoTabla.innerHTML = "<tr><td colspan='3'>Todavía no se registraron lluvias desde el pluviómetro.</td></tr>";
        return;
    }

    cuerpoTabla.innerHTML = "";

    for (let i = 0; i < listaLluvias.length; i++) {
        let lluvia = listaLluvias[i];
        let fechaLimpia = formatearFecha(lluvia.fecha);
        let mm = Number(lluvia.milimetros);
        let aumentoEstimado = Math.round(mm * 8);

        let fila = document.createElement("tr");
        fila.innerHTML = 
            "<td>" + fechaLimpia + "</td>" +
            "<td><b>" + mm.toFixed(2) + " mm</b></td>" +
            "<td>+" + aumentoEstimado + "% de humedad en todas las zonas</td>";

        cuerpoTabla.appendChild(fila);
    }
}

//muestra la fecha
function formatearFecha(fechaISO) {
    let fechaObj = new Date(fechaISO);

    let dia = fechaObj.getDate();
    let mes = fechaObj.getMonth() + 1;
    let horas = fechaObj.getHours();
    let minutos = fechaObj.getMinutes();

    if (dia < 10) { dia = "0" + dia; }
    if (mes < 10) { mes = "0" + mes; }
    if (horas < 10) { horas = "0" + horas; }
    if (minutos < 10) { minutos = "0" + minutos; }

    return dia + "/" + mes + " " + horas + ":" + minutos;
}