
const SUPABASE_URL = "https://weinafafjabyzsjwrmly.supabase.co/";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndlaW5hZmFmamFieXpzandybWx5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxNDA5MzIsImV4cCI6MjExMTcxNjkzMn0.27oimNYkVWpr8JI7KKeyyIQ0u7hOVxK2_kerhww5Mas";

// Inicializamos el cliente de Supabase
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// Variables globales simples
let modoActual = "login"; // Puede ser "login" o "register"
let usuarioActual = null; // Guardará la fila de nuestra tabla 'usuarios'

// al cargar
window.onload = async function() {
    await verificarSesion();
};

// Función para navegar a otro archivo HTML
function irAPagina(nombreArchivo) {
    window.location.href = nombreArchivo;
}

// comprobamos si ya inicio sesion
async function verificarSesion() {
    // Pedimos a Supabase Auth los datos de la sesión actual
    const respuesta = await supabaseClient.auth.getSession();
    const sesion = respuesta.data.session;

    if (sesion != null) {
        // Buscamos los datos del usuario en NUESTRA tabla 'usuarios'
        const consulta = await supabaseClient
            .from("usuarios")
            .select("*")
            .eq("id", sesion.user.id)
            .single();

        if (consulta.data != null) {
            usuarioActual = consulta.data;
        } else {
            // Respaldo por si aún no existe fila en la tabla 'usuarios'
            usuarioActual = {
                id: sesion.user.id,
                nombre: sesion.user.email,
                email: sesion.user.email
            };
        }

        mostrarPantallaLogueado(true);
    } else {
        usuarioActual = null;
        mostrarPantallaLogueado(false);
    }
}

// Muestra u oculta las cajas según si hay sesión o no
function mostrarPantallaLogueado(estaLogueado) {
    const cajaLogin = document.getElementById("auth-box");
    const cajaBienvenida = document.getElementById("logged-box");

    if (estaLogueado == true) {
        cajaLogin.style.display = "none";
        cajaBienvenida.style.display = "block";

        document.getElementById("nombre-usuario-logged").innerText = usuarioActual.nombre;
        document.getElementById("uid-usuario-logged").innerText = usuarioActual.id;
    } else {
        cajaLogin.style.display = "block";
        cajaBienvenida.style.display = "none";
    }
}

// cambio entre la pestaña de iniciar y registrarse
function cambiarModoAuth(nuevoModo) {
    modoActual = nuevoModo;

    const tabLogin = document.getElementById("tab-login");
    const tabRegister = document.getElementById("tab-register");
    const campoNombre = document.getElementById("campo-nombre");
    const botonSubmit = document.getElementById("btn-auth-submit");

    if (modoActual == "login") {
        tabLogin.classList.add("active");
        tabRegister.classList.remove("active");
        campoNombre.style.display = "none";
        botonSubmit.innerText = "Ingresar al Sistema";
    } else {
        tabRegister.classList.add("active");
        tabLogin.classList.remove("active");
        campoNombre.style.display = "block";
        botonSubmit.innerText = "Crear mi Cuenta";
    }
}

// procesa el form del registro o el login
async function procesarAutenticacion(event) {
    // Evita que la página se recargue al enviar el formulario
    event.preventDefault();

    const email = document.getElementById("auth-email").value.trim();
    const password = document.getElementById("auth-password").value;
    const nombre = document.getElementById("auth-nombre").value.trim();
    const botonSubmit = document.getElementById("btn-auth-submit");

    botonSubmit.disabled = true;

    if (modoActual == "register") {
        if (nombre == "") {
            alert("Por favor ingresa tu nombre completo.");
            botonSubmit.disabled = false;
            return;
        }

        botonSubmit.innerText = "Creando cuenta...";

        // Paso A: Registramos el correo y contraseña en Supabase Auth
        const respuestaAuth = await supabaseClient.auth.signUp({
            email: email,
            password: password
        });

        if (respuestaAuth.error != null) {
            alert("Error al registrarse: " + respuestaAuth.error.message);
        } else {
            const nuevoUsuarioAuth = respuestaAuth.data.user;

            // Paso B: Guardamos los datos en NUESTRA tabla 'usuarios'
            const respuestaTabla = await supabaseClient
                .from("usuarios")
                .insert([
                    {
                        id: nuevoUsuarioAuth.id,
                        nombre: nombre,
                        email: email
                    }
                ]);

            if (respuestaTabla.error != null) {
                alert("Cuenta creada, pero hubo un error al guardar en la tabla usuarios: " + respuestaTabla.error.message);
            } else {
                alert("¡Cuenta creada y guardada en la tabla usuarios!");
            }

            await verificarSesion();
        }
    } else {
        botonSubmit.innerText = "Ingresando...";

        // Iniciamos sesión con correo y contraseña
        const respuesta = await supabaseClient.auth.signInWithPassword({
            email: email,
            password: password
        });

        if (respuesta.error != null) {
            alert("Correo o contraseña incorrectos.");
        } else {
            await verificarSesion();
        }
    }

    // Restauramos el botón
    botonSubmit.disabled = false;
    if (modoActual == "login") {
        botonSubmit.innerText = "Ingresar al Sistema";
    } else {
        botonSubmit.innerText = "Crear mi Cuenta";
    }
}

// para cerrar sesion
async function cerrarSesion() {
    await supabaseClient.auth.signOut();
    
    // Limpiamos los campos de texto
    document.getElementById("auth-email").value = "";
    document.getElementById("auth-password").value = "";
    document.getElementById("auth-nombre").value = "";

    usuarioActual = null;
    mostrarPantallaLogueado(false);
}