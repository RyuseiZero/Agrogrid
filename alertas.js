const SUPABASE_URL = "https://weinafafjabyzsjwrmly.supabase.co/";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndlaW5hZmFmamFieXpzandybWx5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxNDA5MzIsImV4cCI6MjExMTcxNjkzMn0.27oimNYkVWpr8JI7KKeyyIQ0u7hOVxK2_kerhww5Mas";

const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let usuarioActual = null;

// Reglas del proyecto (mismas que en tablero.js)
const HUMEDAD_MINIMA_OPTIMA = 45; // Menos de 45% es crítica
const MAX_DIAS_SIN_RIEGO = 3;     // Más de 3 días dispara alerta prioritaria
const PERDIDA_HUMEDAD_POR_DIA = 10; // Baja 10% por cada día real sin riego

// cuando carga pasa esto
window.onload = async function() {
    const respuesta = await supabaseClient.auth.getSession();
    const sesion = respuesta.data.session;

    if (sesion == null) {
        document.getElementById("lock-alertas").style.display = "block";
        document.getElementById("content-alertas").style.display = "none";
        return;
    }

    usuarioActual = sesion.user;
    document.getElementById("lock-alertas").style.display = "none";
    document.getElementById("content-alertas").style.display = "block";

    await cargarDatosAlertas();
};

function irAPagina(nombreArchivo) {
    window.location.href = nombreArchivo;
}

// funcion que calcula el riego desde los dias reales
function calcularDiasTranscurridos(fechaUltimoRiegoISO) {
    if (fechaUltimoRiegoISO == null) {
        return 0;
    }

    let fechaActual = new Date();
    let fechaRiego = new Date(fechaUltimoRiegoISO);

    let diferenciaMs = fechaActual.getTime() - fechaRiego.getTime();
    let milisegundosEnUnDia = 1000 * 60 * 60 * 24;
    let diasPasados = Math.floor(diferenciaMs / milisegundosEnUnDia);

    if (diasPasados < 0) {
        diasPasados = 0;
    }

    return diasPasados;
}

// estadisticas
async function cargarDatosAlertas() {
    const consultaZonas = await supabaseClient
        .from("zonas")
        .select("*")
        .eq("user_id", usuarioActual.id);

    if (consultaZonas.error != null) {
        alert("Error al cargar zonas: " + consultaZonas.error.message);
        return;
    }

    const consultaLluvias = await supabaseClient
        .from("lluvias")
        .select("milimetros")
        .eq("user_id", usuarioActual.id);

    let listaZonas = consultaZonas.data;
    let listaLluvias = [];
    if (consultaLluvias.data != null) {
        listaLluvias = consultaLluvias.data;
    }

    calcularYMostrarResumen(listaZonas, listaLluvias);
}

// simplemente procesar datos
function calcularYMostrarResumen(listaZonas, listaLluvias) {
    // A) Sumamos el total de lluvia caída
    let totalLluvia = 0;
    for (let i = 0; i < listaLluvias.length; i++) {
        totalLluvia = totalLluvia + Number(listaLluvias[i].milimetros);
    }
    document.getElementById("stat-lluvia-total").innerText = totalLluvia.toFixed(2) + " mm";

    if (listaZonas.length == 0) {
        document.getElementById("lista-alertas-detalle").innerHTML = 
            "<p>Aún no tienes zonas cargadas. Ve a la pestaña <b>Tablero</b> para inicializar tus parcelas.</p>";
        return;
    }

    // B) Calculamos días reales y humedad actual de cada zona, y filtramos las críticas
    let zonasCriticas = [];
    let mayorDiasSinRiego = 0;
    let zonaMasCritica = null;

    for (let i = 0; i < listaZonas.length; i++) {
        let zona = listaZonas[i];

        // Calculamos días reales desde la fecha guardada en 'ultimo_riego'
        let diasReales = calcularDiasTranscurridos(zona.ultimo_riego);
        let humedadActual = zona.humedad - (diasReales * PERDIDA_HUMEDAD_POR_DIA);
        if (humedadActual < 0) {
            humedadActual = 0;
        }

        // Guardamos esos valores calculados dentro del objeto para usarlos abajo
        zona.dias_reales = diasReales;
        zona.humedad_actual = humedadActual;

        // Guardamos el récord máximo de días sin riego
        if (diasReales > mayorDiasSinRiego) {
            mayorDiasSinRiego = diasReales;
        }

        // Verificamos si cumple condición de alerta (humedad < 45% O más de 3 días sin riego)
        if (humedadActual < HUMEDAD_MINIMA_OPTIMA || diasReales > MAX_DIAS_SIN_RIEGO) {
            zonasCriticas.push(zona);

            // Determinamos si esta zona es la de máxima prioridad (la de menor humedad actual)
            if (zonaMasCritica == null || humedadActual < zonaMasCritica.humedad_actual) {
                zonaMasCritica = zona;
            }
        }
    }

    // C) Ordenamos las zonas críticas de menor a mayor humedad actual (ordenamiento burbuja)
    for (let i = 0; i < zonasCriticas.length - 1; i++) {
        for (let j = 0; j < zonasCriticas.length - 1 - i; j++) {
            if (zonasCriticas[j].humedad_actual > zonasCriticas[j + 1].humedad_actual) {
                let auxiliar = zonasCriticas[j];
                zonasCriticas[j] = zonasCriticas[j + 1];
                zonasCriticas[j + 1] = auxiliar;
            }
        }
    }

    // D) Actualizamos las 4 tarjetas superiores del boceto
    document.getElementById("stat-zonas-criticas").innerText = zonasCriticas.length + " Zonas";
    document.getElementById("stat-max-dias").innerText = mayorDiasSinRiego + " días";

    if (zonaMasCritica != null) {
        document.getElementById("stat-zona-prioridad").innerText = "Zona " + zonaMasCritica.codigo;
    } else {
        document.getElementById("stat-zona-prioridad").innerText = "Todo Óptimo";
    }

    // E) Dibujamos la lista detallada de alertas abajo
    const contenedorDetalle = document.getElementById("lista-alertas-detalle");

    if (zonasCriticas.length == 0) {
        contenedorDetalle.innerHTML = 
            "<div class='stat green-light'>Todas tus zonas tienen buena humedad y menos de " + 
            MAX_DIAS_SIN_RIEGO + " días sin riego. No hay alertas activas.</div>";
        return;
    }

    contenedorDetalle.innerHTML = "";

    for (let i = 0; i < zonasCriticas.length; i++) {
        let z = zonasCriticas[i];
        let filaAlerta = document.createElement("div");
        filaAlerta.className = "stat red-light";
        filaAlerta.style.marginBottom = "10px";

        let etiquetaPrioridad = "";
        if (i == 0) {
            etiquetaPrioridad = " [PRIORIDAD MÁXIMA]";
        }

        let motivo = "";
        if (z.dias_reales > MAX_DIAS_SIN_RIEGO) {
            motivo = "Superó los " + MAX_DIAS_SIN_RIEGO + " días sin riego (" + z.dias_reales + " días)";
        } else {
            motivo = "Humedad por debajo del " + HUMEDAD_MINIMA_OPTIMA + "%";
        }

        filaAlerta.innerHTML = 
            "<b>Zona " + z.codigo + etiquetaPrioridad + ":</b> " +
            "Humedad actual <b>" + z.humedad_actual + "%</b> — " + motivo + ".";

        contenedorDetalle.appendChild(filaAlerta);
    }
}