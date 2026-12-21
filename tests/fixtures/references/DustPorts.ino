// Arduino Mega 2560 or Uno R3. USB only. No motor or vacuum.
// Each roller switch COM to GND, NO to D2 Shaper, D3 saw, D4 sander.
// Open Serial Monitor at 115200 baud. Hold each switch for >30 ms.
const byte ports[] = {2,3,4};
void setup() {
  Serial.begin(115200);
  for (byte i=0;i<3;i++) pinMode(ports[i],INPUT_PULLUP);
}
void loop() {
  static byte last=255, reported=255;
  static unsigned long changed=0;
  byte mask=0;
  for(byte i=0;i<3;i++) if(digitalRead(ports[i])==LOW) mask |= 1U<<i;
  unsigned long now=millis();
  if(mask!=last){last=mask;changed=now;}
  if(now-changed<30 || reported==mask) return;
  reported=mask;
  switch(mask){
    case 0: Serial.println("No port detected"); break;
    case 1: Serial.println("Shaper"); break;
    case 2: Serial.println("Table saw"); break;
    case 4: Serial.println("Sander"); break;
    default: Serial.println("Fault - multiple switches"); break;
  }
}
