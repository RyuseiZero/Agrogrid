// =========================================================
// CONFIGURACIÓN DE SUPABASE
// (Pega aquí las mismas credenciales que usaste en inicio.js)
// =========================================================
const SUPABASE_URL = "https://TU_PROYECTO.supabase.co";
const SUPABASE_KEY = "TU_CLAVE_ANON_PUBLICA";

const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// Variables globales simples
let usuarioActual = null;
let mapaLeaflet = null;
let listaZonas = [];          // Zonas traídas de Supabase con su humedad y coordenadas
let rectangulosEnMapa = [];   // Capas dibujadas en Leaflet

let modoActual = "NEUTRO";    // Puede ser "NEUTRO", "DIBUJANDO" o "BORRANDO"
let primerPunto = null;
let segundoPunto = null;
let rectanguloGuia = null;
let globosVisibles = false;

// Reglas de humedad (idénticas a tablero.js y alertas.js)
const HUMEDAD_MINIMA_OPTIMA = 45;
const MAX_DIAS_SIN_RIEGO = 3;
const PERDIDA_HUMEDAD_POR_DIA = 10;

// =========================================================
// 1. AL CARGAR LA PÁGINA
// =========================================================
window.onload = async function() {
    const respuesta = await supabaseClient.auth.getSession();
    const sesion = respuesta.data.session;

    if (sesion == null) {
        document.getElementById("lock-mapa").style.display = "block";
        document.getElementById("content-mapa").style.display = "none";
        return;
    }

    usuarioActual = sesion.user;
    document.getElementById("lock-mapa").style.display = "none";
    document.getElementById("content-mapa").style.display = "block";

    inicializarMapaSatelital();
    await cargarZonasEnMapa();
};

function irAPagina(nombreArchivo) {
    window.location.href = nombreArchivo;
}

// =========================================================
// 2. INICIALIZAR LEAFLET CON CAPA SATELITAL DE GOOGLE
// =========================================================
function inicializarMapaSatelital() {
    // Centrado por defecto en zona agrícola de Buenos Aires (ajustable con el buscador)
    mapaLeaflet = L.map("map").setView([-34.7000, -58.6833], 16);

    // Capa híbrida satelital (igual que en tu Mapa.html original)
    L.tileLayer("https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}", {
        attribution: "&copy; Google Maps"
    }).addTo(mapaLeaflet);

    // Buscador de localidades / campos
    L.Control.geocoder({
        defaultMarkGeocode: true,
        placeholder: "Buscar campo o localidad..."
    }).addTo(mapaLeaflet);

    // Eventos del mouse para dibujar rectángulos con 2 clics
    mapaLeaflet.on("click", function(evento) {
        if (modoActual != "DIBUJANDO") {
            return;
        }

        if (primerPunto == null) {
            primerPunto = evento.latlng;
            document.getElementById("texto-estado-mapa").innerHTML = 
                "Primer punto marcado. Ahora haz clic en la <b>esquina opuesta</b> para cerrar la parcela.";
            mapaLeaflet.on("mousemove", previsualizarRectangulo);
        } else {
            segundoPunto = evento.latlng;
            mapaLeaflet.off("mousemove", previsualizarRectangulo);
            abrirModalAsignacion();
        }
    });
}

function previsualizarRectangulo(evento) {
    if (primerPunto == null) {
        return;
    }

    let limites = [primerPunto, evento.latlng];

    if (rectanguloGuia == null) {
        rectanguloGuia = L.rectangle(limites, {
            color: "#3498db",
            fillColor: "#3498db",
            fillOpacity: 0.25,
            weight: 2
        }).addTo(mapaLeaflet);
    } else {
        rectanguloGuia.setBounds(limites);
    }
}

// =========================================================
// 3. CÁLCULO TEMPORAL DE HUMEDAD (IGUAL QUE EN TABLERO.JS)
// =========================================================
function calcularDiasTranscurridos(fechaUltimoRiegoISO) {
    if (fechaUltimoRiegoISO == null) {
        return 0;
    }
    let ahora = new Date().getTime();
    let riego = new Date(fechaUltimoRiegoISO).getTime();
    let dias = Math.floor((ahora - riego) / (1000 * 60 * 60 * 24));
    if (dias < 0) {
        dias = 0;
    }
    return dias;
}

// =========================================================
// 4. CARGAR ZONAS DESDE SUPABASE Y DIBUJARLAS EN EL MAPA
// =========================================================
async function cargarZonasEnMapa() {
    const consulta = await supabaseClient
        .from("zonas")
        .select("*")
        .eq("user_id", usuarioActual.id)
        .order("codigo", { ascending: true });

    if (consulta.error != null) {
        alert("Error al cargar zonas: " + consulta.error.message);
        return;
    }

    listaZonas = consulta.data;

    // Si todavía no entró nunca a Tablero, avisamos
    if (listaZonas.length == 0) {
        document.getElementById("tabla-zonas-mapa").innerHTML = 
            "<tr><td colspan='3'>Primero entra a <b>Tablero</b> para inicializar las zonas A1-C3.</td></tr>";
        return;
    }

    // Calculamos la humedad real actual de cada zona
    for (let i = 0; i < listaZonas.length; i++) {
        let z = listaZonas[i];
        let diasReales = calcularDiasTranscurridos(z.ultimo_riego);
        let humedadActual = z.humedad - (diasReales * PERDIDA_HUMEDAD_POR_DIA);
        if (humedadActual < 0) {
            humedadActual = 0;
        }
        z.dias_reales = diasReales;
        z.humedad_actual = humedadActual;
    }

    dibujarTodasLasParcelasEnMapa();
}

function dibujarTodasLasParcelasEnMapa() {
    // Limpiamos rectángulos anteriores si existían
    for (let i = 0; i < rectangulosEnMapa.length; i++) {
        mapaLeaflet.removeLayer(rectangulosEnMapa[i].capa);
    }
    rectangulosEnMapa = [];

    const cuerpoTabla = document.getElementById("tabla-zonas-mapa");
    cuerpoTabla.innerHTML = "";

    let hayZonasUbicadas = false;
    let grupoLimites = [];

    for (let i = 0; i < listaZonas.length; i++) {
        let z = listaZonas[i];

        // Solo dibujamos en el mapa las zonas que ya tienen coordenadas guardadas
        if (z.lat1 != null && z.lng1 != null && z.lat2 != null && z.lng2 != null) {
            hayZonasUbicadas = true;

            let esCritica = (z.humedad_actual < HUMEDAD_MINIMA_OPTIMA || z.dias_reales > MAX_DIAS_SIN_RIEGO);
            let colorParcela = "#2ecc71"; // Verde si está óptima
            let estadoTexto = "Óptima";

            if (esCritica) {
                colorParcela = "#e53935"; // Rojo si necesita riego urgente
                estadoTexto = "CRÍTICA";
            }

            let nombreCultivo = "";
            if (z.cultivo != null && z.cultivo != "") {
                nombreCultivo = " (" + z.cultivo + ")";
            }

            let limites = [[z.lat1, z.lng1], [z.lat2, z.lng2]];
            grupoLimites.push([z.lat1, z.lng1]);
            grupoLimites.push([z.lat2, z.lng2]);

            let rectangulo = L.rectangle(limites, {
                color: colorParcela,
                fillColor: colorParcela,
                fillOpacity: 0.45,
                weight: 3
            }).addTo(mapaLeaflet);

            // Globo informativo con los datos reales de humedad y días sin riego
            let textoGlobo = 
                "<b>Zona " + z.codigo + nombreCultivo + "</b><br>" +
                "Humedad: <b>" + z.humedad_actual + "%</b><br>" +
                "Sin riego: " + z.dias_reales + " días (" + estadoTexto + ")";

            rectangulo.bindPopup(textoGlobo, { autoClose: false, closeOnClick: false });

            // Si el usuario hace clic en el rectángulo mientras está en modo BORRAR
            rectangulo.on("click", async function(evento) {
                if (modoActual == "BORRANDO") {
                    L.DomEvent.stopPropagation(evento);
                    let confirmar = confirm("¿Quitar la ubicación satelital de la Zona " + z.codigo + "?");
                    if (confirmar) {
                        await borrarCoordenadasZona(z.id);
                    }
                }
            });

            rectangulosEnMapa.push({
                codigo: z.codigo,
                capa: rectangulo
            });

            // Agregamos la fila a la tabla lateral izquierda
            let fila = document.createElement("tr");
            fila.style.cursor = "pointer";
            fila.innerHTML = 
                "<td><b>" + z.codigo + "</b>" + nombreCultivo + "</td>" +
                "<td>" + z.humedad_actual + "%</td>" +
                "<td style='color:" + colorParcela + "; font-weight:bold;'>" + estadoTexto + "</td>";

            fila.onclick = function() {
                mapaLeaflet.fitBounds(rectangulo.getBounds());
                rectangulo.openPopup();
            };

            cuerpoTabla.appendChild(fila);
        }
    }

    if (hayZonasUbicadas == false) {
        cuerpoTabla.innerHTML = 
            "<tr><td colspan='3'>Aún no ubicaste ninguna parcela en el mapa. Usa el botón verde de arriba.</td></tr>";
    } else if (grupoLimites.length > 0) {
        // Centramos automáticamente la cámara para ver todas las parcelas dibujadas
        mapaLeaflet.fitBounds(grupoLimites, { padding: [40, 40] });
    }
}

// =========================================================
// 5. BOTONES DE MODO DIBUJO, BORRADO Y GLOBOS
// =========================================================
function activarModoDibujo() {
    if (modoActual == "DIBUJANDO") {
        resetearModos();
        return;
    }
    resetearModos();
    modoActual = "DIBUJANDO";
    document.getElementById("btn-dibujar-zona").classList.add("activo");
    document.getElementById("texto-estado-mapa").innerHTML = 
        "<b>Modo Dibujo Activo:</b> Haz clic en una esquina de la parcela en el mapa.";
}

function activarModoBorrado() {
    if (modoActual == "BORRANDO") {
        resetearModos();
        return;
    }
    resetearModos();
    modoActual = "BORRANDO";
    document.getElementById("btn-borrar-zona").classList.add("activo");
    document.getElementById("texto-estado-mapa").innerHTML = 
        "<b>Modo Borrado Activo:</b> Haz clic sobre cualquier rectángulo del mapa para quitarlo.";
}

function resetearModos() {
    modoActual = "NEUTRO";
    primerPunto = null;
    segundoPunto = null;
    mapaLeaflet.off("mousemove", previsualizarRectangulo);

    if (rectanguloGuia != null) {
        mapaLeaflet.removeLayer(rectanguloGuia);
        rectanguloGuia = null;
    }

    document.getElementById("btn-dibujar-zona").classList.remove("activo");
    document.getElementById("btn-borrar-zona").classList.remove("activo");
    document.getElementById("texto-estado-mapa").innerHTML = 
        "Haz clic en <b>"Ubicar Zona en Mapa"</b> y marca dos esquinas opuestas para dibujar la parcela.";
}

function alternarTodosLosGlobos() {
    globosVisibles = !globosVisibles;
    for (let i = 0; i < rectangulosEnMapa.length; i++) {
        if (globosVisibles) {
            rectangulosEnMapa[i].capa.openPopup();
        } else {
            rectangulosEnMapa[i].capa.closePopup();
        }
    }
}

// =========================================================
// 6. MODAL Y GUARDADO EN SUPABASE
// =========================================================
function abrirModalAsignacion() {
    document.getElementById("modal-vincular").style.display = "flex";
}

function cancelarDibujo() {
    document.getElementById("modal-vincular").style.display = "none";
    document.getElementById("input-cultivo-zona").value = "";
    resetearModos();
}

async function guardarCoordenadasZona() {
    let codigoElegido = document.getElementById("select-codigo-zona").value;
    let cultivoTexto = document.getElementById("input-cultivo-zona").value.trim();

    // Buscamos el ID de esa zona en listaZonas
    let idZonaTarget = null;
    for (let i = 0; i < listaZonas.length; i++) {
        if (listaZonas[i].codigo == codigoElegido) {
            idZonaTarget = listaZonas[i].id;
        }
    }

    if (idZonaTarget == null) {
        alert("Primero debes inicializar las zonas entrando una vez a la pestaña Tablero.");
        cancelarDibujo();
        return;
    }

    const actualizacion = await supabaseClient
        .from("zonas")
        .update({
            lat1: primerPunto.lat,
            lng1: primerPunto.lng,
            lat2: segundoPunto.lat,
            lng2: segundoPunto.lng,
            cultivo: cultivoTexto
        })
        .eq("id", idZonaTarget);

    if (actualizacion.error != null) {
        alert("Error al guardar ubicación: " + actualizacion.error.message);
        return;
    }

    cancelarDibujo();
    await cargarZonasEnMapa();
}

async function borrarCoordenadasZona(idZona) {
    const actualizacion = await supabaseClient
        .from("zonas")
        .update({
            lat1: null,
            lng1: null,
            lat2: null,
            lng2: null
        })
        .eq("id", idZona);

    if (actualizacion.error != null) {
        alert("Error al quitar ubicación: " + actualizacion.error.message);
        return;
    }

    resetearModos();
    await cargarZonasEnMapa();
}
