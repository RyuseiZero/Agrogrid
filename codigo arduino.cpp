#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>


#define WIFI_SSID "pobre pobre necesita wifi"
#define WIFI_PASSWORD "soypobrenecesitowifi"

// cosa muy importante aca pegar el UUID de tu usuario de Supabase (el que aparece en index.html al entrar)
//ahora pegue el del usuario yoyo con el mail de ryusei
#define USER_UID "1acd1226-9762-4003-a2e2-16c764181c95"


#define SUPABASE_URL "https://weinafafjabyzsjwrmly.supabase.co"
#define SUPABASE_ANON_KEY "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndlaW5hZmFmamFieXpzandybWx5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxNDA5MzIsImV4cCI6MjExMTcxNjkzMn0.27oimNYkVWpr8JI7KKeyyIQ0u7hOVxK2_kerhww5Mas"
// ==================================

#define PIN_PULSO_MANUAL 27  // Conectar un cable al Pin D27 y otro a GND para simular pulsos
#define PIN_LED_TEST 2       // LED azul integrado del ESP32

const float MM_POR_PULSO = 0.28;              // Cada contacto equivale a 0.28 mm de lluvia
const unsigned long ESPERA_AGRUPAR_MS = 3000; // Espera 3 seg tras dejar de tocar los cables para enviar todo junto

volatile int contadorPulsos = 0;
volatile unsigned long ultimoPulsoTiempo = 0;

// Interrupción cada vez que los cables se tocan (Pin 27 conectado a GND)
void IRAM_ATTR detectarContacto() {
  unsigned long tiempoActual = millis();
  // Antirrebote de 200 ms para que un solo toque de cables no cuente 20 pulsos seguidos
  if (tiempoActual - ultimoPulsoTiempo > 200) {
    contadorPulsos++;
    ultimoPulsoTiempo = tiempoActual;
  }
}

// Función que inserta la lluvia caída en nuestra tabla 'lluvias' de Supabase
bool enviarLluviaASupabase(float milimetrosCaidos) {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("WiFi desconectado, no se pudo enviar a Supabase.");
    return false;
  }

  WiFiClientSecure client;
  client.setInsecure();

  HTTPClient http;
  String endpoint = String(SUPABASE_URL) + "/rest/v1/lluvias";

  if (!http.begin(client, endpoint)) {
    Serial.println("Error al iniciar conexión HTTP.");
    return false;
  }

  // Cabeceras obligatorias de Supabase
  http.addHeader("Content-Type", "application/json");
  http.addHeader("apikey", SUPABASE_ANON_KEY);
  http.addHeader("Authorization", "Bearer " + String(SUPABASE_ANON_KEY));
  http.addHeader("Prefer", "return=minimal");

  // Armamos el JSON con los nombres exactos de las columnas de la tabla 'lluvias'
  JsonDocument doc;
  doc["user_id"] = USER_UID;
  doc["milimetros"] = milimetrosCaidos;

  String payload;
  serializeJson(doc, payload);

  int httpCode = http.POST(payload);
  Serial.printf("Supabase POST -> HTTP %d\n", httpCode);

  if (httpCode >= 200 && httpCode < 300) {
    Serial.println("Lluvia guardada correctamente en Supabase.");
    http.end();
    return true;
  } else {
    String response = http.getString();
    Serial.println("Error al guardar: " + response);
    http.end();
    return false;
  }
}

void setup() {
  Serial.begin(115200);

  // INPUT_PULLUP mantiene el pin en HIGH; al tocar GND baja a LOW y dispara FALLING
  pinMode(PIN_PULSO_MANUAL, INPUT_PULLUP);
  pinMode(PIN_LED_TEST, OUTPUT);

  attachInterrupt(digitalPinToInterrupt(PIN_PULSO_MANUAL), detectarContacto, FALLING);

  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.print("Conectando a WiFi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(400);
    Serial.print(".");
  }
  Serial.println("\nWiFi conectado. IP: " + WiFi.localIP().toString());
  Serial.println("Listo. Toca el cable de D27 con GND para simular lluvia.");
}

void loop() {
  // Si hubo al menos un toque de cables y ya pasaron 3 segundos desde el último toque
  if (contadorPulsos > 0 && (millis() - ultimoPulsoTiempo > ESPERA_AGRUPAR_MS)) {
    noInterrupts();
    int pulsosNuevos = contadorPulsos;
    contadorPulsos = 0;
    interrupts();

    // Parpadeo del LED azul para confirmar que registró los toques
    digitalWrite(PIN_LED_TEST, HIGH);
    delay(150);
    digitalWrite(PIN_LED_TEST, LOW);

    float mmCalculados = pulsosNuevos * MM_POR_PULSO;

    Serial.printf("Toques detectados: %d | Lluvia a enviar: %.2f mm\n", pulsosNuevos, mmCalculados);
    enviarLluviaASupabase(mmCalculados);
  }
}