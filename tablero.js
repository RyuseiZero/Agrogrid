const SUPABASE_URL = "https://weinafafjabyzsjwrmly.supabase.co/";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndlaW5hZmFmamFieXpzandybWx5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxNDA5MzIsImV4cCI6MjExMTcxNjkzMn0.27oimNYkVWpr8JI7KKeyyIQ0u7hOVxK2_kerhww5Mas";

const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// Variables globales simples
let usuarioActual = null;
let listaZonas = [];          // Array con las 9 zonas (A1 a C3) traídas de Supabase
let zonaSeleccionada = null;  // Objeto de la zona a la que el usuario le hizo clic
let graficoBarras = null;     // Gráfico de Chart.js

// Reglas del proyecto
const HUMEDAD_MINIMA_OPTIMA = 45; // Menos de 45% pasa a Rojo
const MAX_DIAS_SIN_RIEGO = 3;     // Más de 3 días pasa a Rojo (Alerta crítica)
const PERDIDA_HUMEDAD_POR_DIA = 10; // Baja 10% de humedad por cada día sin riego ni lluvia

// cuando carga
window.onload = async function() {
    const respuesta = await supabaseClient.auth.getSession();
    const sesion = respuesta.data.session;

    if (sesion == null) {
        // Si no inició sesión, mostramos el cartel de bloqueo
        document.getElementById("lock-tablero").style.display = "block";
        document.getElementById("content-tablero").style.display = "none";
        return;
    }

    usuarioActual = sesion.user;
    document.getElementById("lock-tablero").style.display = "none";
    document.getElementById("content-tablero").style.display = "block";

    // Cargamos las zonas y el total de lluvia desde Supabase
    await cargarOCrearZonas();
    await cargarTotalLluvia();
};

function irAPagina(nombreArchivo) {
    window.location.href = nombreArchivo;
}

// calcular dias desde ultimo riego
function calcularDiasTranscurridos(fechaUltimoRiegoISO) {
    if (fechaUltimoRiegoISO == null) {
        return 0;
    }

    let fechaActual = new Date();
    let fechaRiego = new Date(fechaUltimoRiegoISO);

    // Restamos las fechas en milisegundos y dividimos por los milisegundos de un día
    let diferenciaMs = fechaActual.getTime() - fechaRiego.getTime();
    let milisegundosEnUnDia = 1000 * 60 * 60 * 24;
    let diasPasados = Math.floor(diferenciaMs / milisegundosEnUnDia);

    if (diasPasados < 0) {
        diasPasados = 0;
    }

    return diasPasados;
}

// carga las 9 zonas o las crea si no existia el usuario
async function cargarOCrearZonas() {
    const consulta = await supabaseClient
        .from("zonas")
        .select("*")
        .eq("user_id", usuarioActual.id)
        .order("codigo", { ascending: true });

    if (consulta.error != null) {
        alert("Error al cargar zonas: " + consulta.error.message);
        return;
    }

    // Si el usuario es nuevo y tiene 0 zonas, creamos las 9 celdas iniciales (A1 a C3)
    if (consulta.data.length == 0) {
        const codigosIniciales = ["A1", "A2", "A3", "B1", "B2", "B3", "C1", "C2", "C3"];
        const humedadesBase = [85, 80, 75, 78, 60, 68, 72, 62, 75];
        const diasSimuladosAtras = [1, 1, 4, 1, 3, 4, 0, 3, 5];

        let filasNuevas = [];
        let ahoraMs = new Date().getTime();
        let unDiaMs = 1000 * 60 * 60 * 24;

        for (let i = 0; i < codigosIniciales.length; i++) {
            // Calculamos la fecha hacia atrás para que las zonas críticas ya arranquen con sus días reales
            let fechaPasada = new Date(ahoraMs - (diasSimuladosAtras[i] * unDiaMs)).toISOString();

            let nuevaFila = {
                user_id: usuarioActual.id,
                codigo: codigosIniciales[i],
                humedad: humedadesBase[i], // Humedad base al momento del último riego
                dias_sin_riego: diasSimuladosAtras[i],
                ultimo_riego: fechaPasada
            };
            filasNuevas.push(nuevaFila);
        }

        const insercion = await supabaseClient
            .from("zonas")
            .insert(filasNuevas)
            .select();

        if (insercion.error != null) {
            alert("Error al crear zonas iniciales: " + insercion.error.message);
            return;
        }

        listaZonas = insercion.data;
    } else {
        listaZonas = consulta.data;
    }

    // Calculamos los días reales y la humedad actual de cada zona
    aplicarCalculoTemporalEnZonas();

    dibujarMatrizZonas();
    actualizarGrafico();
}

// Calcula cuántos días pasaron desde 'ultimo_riego' y descuenta 10% de humedad por día
function aplicarCalculoTemporalEnZonas() {
    for (let i = 0; i < listaZonas.length; i++) {
        let zona = listaZonas[i];
        let diasReales = calcularDiasTranscurridos(zona.ultimo_riego);

        // La columna 'humedad' de Supabase guarda la humedad base del último riego/lluvia
        let humedadCalculada = zona.humedad - (diasReales * PERDIDA_HUMEDAD_POR_DIA);
        if (humedadCalculada < 0) {
            humedadCalculada = 0;
        }

        zona.dias_reales = diasReales;
        zona.humedad_actual = humedadCalculada;
    }
}

// escribe la matriz de 3x3 en el html
function dibujarMatrizZonas() {
    const contenedor = document.getElementById("contenedor-matriz");
    contenedor.innerHTML = "";

    for (let i = 0; i < listaZonas.length; i++) {
        let zona = listaZonas[i];

        let caja = document.createElement("div");
        caja.className = "celda-zona";

        // Decidimos si va Verde (Óptima) o Roja (Crítica) usando los valores reales calculados
        if (zona.humedad_actual < HUMEDAD_MINIMA_OPTIMA || zona.dias_reales > MAX_DIAS_SIN_RIEGO) {
            caja.classList.add("celda-critica");
        } else {
            caja.classList.add("celda-optima");
        }

        if (zonaSeleccionada != null && zonaSeleccionada.id == zona.id) {
            caja.classList.add("celda-seleccionada");
        }

        caja.innerHTML = zona.codigo + 
            "<span class='celda-subtexto'>" + zona.humedad_actual + "% | " + zona.dias_reales + "d</span>";

        caja.onclick = function() {
            seleccionarZona(zona);
        };

        contenedor.appendChild(caja);
    }
}

// al hacer click se selecciona la zona
function seleccionarZona(zona) {
    zonaSeleccionada = zona;

    dibujarMatrizZonas();

    const botonRegar = document.getElementById("btn-marcar-regada");
    botonRegar.disabled = false;
    botonRegar.innerText = "Marcar Zona " + zona.codigo + " como Regada";

    const titulo = document.getElementById("titulo-detalle-zona");
    const texto = document.getElementById("texto-detalle-zona");

    let estadoTexto = "Óptimo (No requiere riego urgente)";
    if (zona.humedad_actual < HUMEDAD_MINIMA_OPTIMA || zona.dias_reales > MAX_DIAS_SIN_RIEGO) {
        estadoTexto = "CRÍTICO (Requiere riego inmediato)";
    }

    titulo.innerText = "Detalle de Zona " + zona.codigo;
    texto.innerHTML = 
        "<b>Humedad actual estimada:</b> " + zona.humedad_actual + "%<br>" +
        "<b>Días sin riego (reales):</b> " + zona.dias_reales + " días<br>" +
        "<b>Estado actual:</b> " + estadoTexto;
}

// marca la zona regada y la guarda en supabase
async function marcarZonaRegada() {
    if (zonaSeleccionada == null) {
        return;
    }

    const botonRegar = document.getElementById("btn-marcar-regada");
    botonRegar.disabled = true;
    botonRegar.innerText = "Guardando riego...";

    const humedadBaseNueva = 85;
    const fechaAhoraISO = new Date().toISOString();

    // Actualizamos en Supabase: humedad base = 85% y ultimo_riego = AHORA
    const actualizacion = await supabaseClient
        .from("zonas")
        .update({
            humedad: humedadBaseNueva,
            dias_sin_riego: 0,
            ultimo_riego: fechaAhoraISO
        })
        .eq("id", zonaSeleccionada.id);

    if (actualizacion.error != null) {
        alert("Error al actualizar zona: " + actualizacion.error.message);
        botonRegar.disabled = false;
        return;
    }

    // Guardamos el registro en la tabla 'historial_riego'
    await supabaseClient
        .from("historial_riego")
        .insert([
            {
                user_id: usuarioActual.id,
                zona_codigo: zonaSeleccionada.codigo,
                detalle: "Riego manual aplicado (Humedad subió a " + humedadBaseNueva + "%)"
            }
        ]);

    // Actualizamos nuestro array local y refrescamos
    for (let i = 0; i < listaZonas.length; i++) {
        if (listaZonas[i].id == zonaSeleccionada.id) {
            listaZonas[i].humedad = humedadBaseNueva;
            listaZonas[i].ultimo_riego = fechaAhoraISO;
            listaZonas[i].dias_reales = 0;
            listaZonas[i].humedad_actual = humedadBaseNueva;
            zonaSeleccionada = listaZonas[i];
        }
    }

    seleccionarZona(zonaSeleccionada);
    actualizarGrafico();
}

// parte del pluviometro donde se simula la lluvia
async function cargarTotalLluvia() {
    const consulta = await supabaseClient
        .from("lluvias")
        .select("milimetros")
        .eq("user_id", usuarioActual.id);

    if (consulta.error != null) {
        return;
    }

    let sumaTotal = 0;
    for (let i = 0; i < consulta.data.length; i++) {
        sumaTotal = sumaTotal + Number(consulta.data[i].milimetros);
    }

    document.getElementById("valor-lluvia-mm").innerText = sumaTotal.toFixed(2);
}

async function registrarLluvia(milimetros) {
    // 1. Guardamos la lluvia en la tabla 'lluvias'
    const insercion = await supabaseClient
        .from("lluvias")
        .insert([
            {
                user_id: usuarioActual.id,
                milimetros: milimetros
            }
        ]);

    if (insercion.error != null) {
        alert("Error al registrar lluvia: " + insercion.error.message);
        return;
    }

    // 2. La lluvia sube la humedad actual de TODAS las zonas y reinicia la fecha de último riego a AHORA
    let aumentoHumedad = Math.round(milimetros * 8);
    let fechaAhoraISO = new Date().toISOString();

    for (let i = 0; i < listaZonas.length; i++) {
        let zona = listaZonas[i];
        let nuevaHumedadBase = zona.humedad_actual + aumentoHumedad;

        if (nuevaHumedadBase > 100) {
            nuevaHumedadBase = 100;
        }

        zona.humedad = nuevaHumedadBase;
        zona.ultimo_riego = fechaAhoraISO;
        zona.dias_reales = 0;
        zona.humedad_actual = nuevaHumedadBase;

        await supabaseClient
            .from("zonas")
            .update({
                humedad: nuevaHumedadBase,
                dias_sin_riego: 0,
                ultimo_riego: fechaAhoraISO
            })
            .eq("id", zona.id);
    }

    await cargarTotalLluvia();
    dibujarMatrizZonas();
    actualizarGrafico();

    if (zonaSeleccionada != null) {
        seleccionarZona(zonaSeleccionada);
    }

    alert("¡Lluvia de " + milimetros + " mm registrada! Aumentó la humedad de todas las zonas.");
}

// =========================================================
// 7. simula un dia sin lluvia ni riego
// (Retrocede 'ultimo_riego' 24 horas en Supabase para probar el cálculo real)
// =========================================================
async function simularPasoUnDia() {
    let unDiaMs = 1000 * 60 * 60 * 24;

    for (let i = 0; i < listaZonas.length; i++) {
        let zona = listaZonas[i];
        let fechaAnterior = new Date(zona.ultimo_riego);
        let nuevaFechaAtras = new Date(fechaAnterior.getTime() - unDiaMs).toISOString();

        zona.ultimo_riego = nuevaFechaAtras;

        await supabaseClient
            .from("zonas")
            .update({
                ultimo_riego: nuevaFechaAtras
            })
            .eq("id", zona.id);
    }

    // Recalculamos días reales y humedad en todas las zonas
    aplicarCalculoTemporalEnZonas();
    dibujarMatrizZonas();
    actualizarGrafico();

    if (zonaSeleccionada != null) {
        seleccionarZona(zonaSeleccionada);
    }
}

// grafico de barras
function actualizarGrafico() {
    const canvas = document.getElementById("graficoHumedad");
    if (canvas == null) {
        return;
    }

    let etiquetas = [];
    let valores = [];
    let colores = [];

    for (let i = 0; i < listaZonas.length; i++) {
        let z = listaZonas[i];
        etiquetas.push(z.codigo);
        valores.push(z.humedad_actual);

        if (z.humedad_actual < HUMEDAD_MINIMA_OPTIMA || z.dias_reales > MAX_DIAS_SIN_RIEGO) {
            colores.push("#e53935");
        } else {
            colores.push("#469635");
        }
    }

    if (graficoBarras != null) {
        graficoBarras.destroy();
    }

    const ctx = canvas.getContext("2d");
    graficoBarras = new Chart(ctx, {
        type: "bar",
        data: {
            labels: etiquetas,
            datasets: [{
                label: "% Humedad Actual",
                data: valores,
                backgroundColor: colores,
                borderRadius: 5
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: {
                    beginAtZero: true,
                    max: 100
                }
            }
        }
    });
}