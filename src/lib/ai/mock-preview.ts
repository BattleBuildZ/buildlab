// A fixed scoreboard page used only by the built-in test provider, so the preview feature can be tried and tested without an AI key.
// It is a table tennis scoreboard for a 240 x 240 screen: games to 11, win by 2, serve changes every 2 points. It touches no hardware.
export const MOCK_SCOREBOARD_HTML = `<style>
*{box-sizing:border-box}
.s{position:relative;width:240px;height:240px;background:#0b0f0c;color:#fff;font-family:Arial,Helvetica,sans-serif;display:flex;align-items:center;justify-content:center}
.g{position:absolute;top:14px;left:0;right:0;text-align:center;font-size:14px;letter-spacing:3px;color:#9aa8a0}
.n{display:flex;gap:6px;align-items:center;font-weight:700;font-size:78px;line-height:1}
.c{font-size:56px;color:#5b6660}
.nm{position:absolute;bottom:36px;left:0;right:0;display:flex;justify-content:space-between;padding:0 18px;font-size:13px;color:#cbd5cf}
.d{display:inline-block;width:12px;height:12px;border-radius:50%;background:#facc15;visibility:hidden;vertical-align:middle}
.d.on{visibility:visible}
.w{position:absolute;bottom:10px;left:0;right:0;text-align:center;font-size:13px;color:#4ade80;height:16px}
</style>
<div class="s"><div class="g" id="g">GAME 1</div>
<div class="n"><span id="a">00</span><span class="c">:</span><span id="b">00</span></div>
<div class="nm"><div><i class="d" id="da"></i> Oliver</div><div>Dara <i class="d" id="db"></i></div></div>
<div class="w" id="w"></div></div>
<script type="application/json" id="buildlab-controls">[{"id":"oliver","label":"+ Oliver"},{"id":"dara","label":"+ Dara"},{"id":"undo","label":"Undo point"}]</script>
<script>
(function(){
var pts=[];
function pad(n){return n<10?"0"+n:""+n}
function tally(){var a=0,b=0;for(var i=0;i<pts.length;i++){if(pts[i]===0)a++;else b++}return[a,b]}
function done(a,b){return Math.max(a,b)>=11&&Math.abs(a-b)>=2}
function draw(){
var t=tally(),a=t[0],b=t[1],n=a+b,s=n<20?Math.floor(n/2)%2:(n-20)%2;
document.getElementById("a").textContent=pad(a);document.getElementById("b").textContent=pad(b);
document.getElementById("da").className="d"+(s===0?" on":"");document.getElementById("db").className="d"+(s===1?" on":"");
document.getElementById("w").textContent=done(a,b)?(a>b?"Oliver":"Dara")+" wins game 1":"";
}
function press(id){
var t=tally();
if(id==="undo"){pts.pop();draw();return}
if(done(t[0],t[1]))return;
if(id==="oliver")pts.push(0);else if(id==="dara")pts.push(1);
draw();
}
window.addEventListener("message",function(e){var d=e.data||{};if(d.buildlab==="control")press(String(d.control))});
draw();
})();
</script>`;
export const MOCK_SCOREBOARD = { kind: "preview", title: "Table tennis scoreboard", summary: "A scoreboard for the 240 x 240 screen with simulated buttons.", file: "scoreboard", display: { width: 240, height: 240, label: "Waveshare ESP32-S3 1.54 in" }, html: MOCK_SCOREBOARD_HTML };
