/* بورسید: موتور محاسباتی سمت مرورگر
   داده خام باید از منبع معتبر به قالب استاندارد Boursid تبدیل شود.
   هیچ داده ساختگی به‌عنوان داده زنده نمایش داده نمی‌شود. */
"use strict";

const Boursid = (() => {
  const num = v => Number.isFinite(Number(v)) ? Number(v) : null;
  const avg = a => a.length ? a.reduce((s,v)=>s+v,0)/a.length : null;

  function sma(values, period) {
    return values.map((_,i) => i+1 < period ? null : avg(values.slice(i+1-period,i+1).filter(Number.isFinite)));
  }
  function ema(values, period) {
    const out = Array(values.length).fill(null), k=2/(period+1);
    let seed=[];
    for(let i=0;i<values.length;i++){
      const v=num(values[i]); if(v===null) continue;
      if(seed.length<period){seed.push(v); if(seed.length===period) out[i]=avg(seed);}
      else out[i]=v*k+out[i-1]*(1-k);
    }
    return out;
  }
  function rsi(closes, period=14) {
    const out=Array(closes.length).fill(null);
    if(closes.length<=period) return out;
    let gains=0, losses=0;
    for(let i=1;i<=period;i++){const d=closes[i]-closes[i-1]; if(d>=0) gains+=d; else losses-=d;}
    let ag=gains/period, al=losses/period;
    out[period]=al===0?100:100-(100/(1+ag/al));
    for(let i=period+1;i<closes.length;i++){
      const d=closes[i]-closes[i-1];
      ag=(ag*(period-1)+Math.max(d,0))/period;
      al=(al*(period-1)+Math.max(-d,0))/period;
      out[i]=al===0?100:100-(100/(1+ag/al));
    }
    return out;
  }
  function macd(closes, fast=12, slow=26, signal=9) {
    const e1=ema(closes,fast), e2=ema(closes,slow);
    const line=closes.map((_,i)=>e1[i]===null||e2[i]===null?null:e1[i]-e2[i]);
    const validStart=line.findIndex(v=>v!==null);
    const compact=line.slice(validStart).map(v=>v===null?NaN:v);
    const sigCompact=ema(compact,signal);
    const sig=Array(closes.length).fill(null);
    sigCompact.forEach((v,i)=>{if(Number.isFinite(v)) sig[validStart+i]=v;});
    return {line,signal:sig,histogram:line.map((v,i)=>v===null||sig[i]===null?null:v-sig[i])};
  }
  function mfi(candles, period=14) {
    const out=Array(candles.length).fill(null), flows=[];
    for(let i=0;i<candles.length;i++){
      const c=candles[i], tp=(c.high+c.low+c.close)/3;
      const raw=tp*c.volume;
      flows.push({tp,positive:0,negative:0});
      if(i>0){const prev=(candles[i-1].high+candles[i-1].low+candles[i-1].close)/3;
        if(tp>prev) flows[i].positive=raw; else if(tp<prev) flows[i].negative=raw;}
      if(i>=period){
        const p=flows.slice(i-period+1,i+1).reduce((s,x)=>s+x.positive,0);
        const n=flows.slice(i-period+1,i+1).reduce((s,x)=>s+x.negative,0);
        out[i]=n===0?100:100-(100/(1+p/n));
      }
    }
    return out;
  }
  function analyzeHistory(candles) {
    const valid=candles.filter(c=>[c.close,c.high,c.low,c.volume].every(v=>Number.isFinite(Number(v))));
    const closes=valid.map(c=>Number(c.close));
    const volumes=valid.map(c=>Number(c.volume));
    const r=rsi(closes), m=macd(closes), f=mfi(valid);
    const last=valid.length-1, prev=valid.length-2;
    const vol20=avg(volumes.slice(Math.max(0,last-20),last));
    return {
      candles:valid,
      latest: last>=0 ? valid[last] : null,
      rsi: r[last] ?? null,
      macd: {line:m.line[last]??null,signal:m.signal[last]??null,histogram:m.histogram[last]??null},
      mfi: f[last]??null,
      volumeAverage20:vol20,
      volumeRatio:vol20 && last>=20 ? volumes[last]/vol20 : null,
      changePercent: prev>=0 && closes[prev] ? (closes[last]-closes[prev])/closes[prev]*100 : null,
      sma20:sma(closes,20)[last]??null,
      sma50:sma(closes,50)[last]??null
    };
  }
  function scan(instruments, filters) {
    const active=Object.entries(filters).filter(([,v])=>v && v.enabled);
    if(!active.length) return instruments;
    return instruments.filter(x=>active.every(([key,f])=>{
      const v=x.metrics||{};
      switch(key){
        case "industry": return !f.value || x.industry===f.value;
        case "suspicious": return num(v.volumeRatio)!==null && v.volumeRatio >= (num(f.min)||2);
        case "volume": return num(v.volumeRatio)!==null && v.volumeRatio >= (num(f.min)||1.5);
        case "realIn": return num(v.realMoneyNet)>0;
        case "realOut": return num(v.realMoneyNet)<0;
        case "smartMoney": return num(v.realMoneyNet)>0 && num(v.volumeRatio)>=(num(f.minVolume)||1.5) && num(v.buyerSellerPower)>1;
        case "power": return num(v.buyerSellerPower)!==null && v.buyerSellerPower >= (num(f.min)||1.5);
        case "rsi": return num(v.rsi)!==null && v.rsi >= (num(f.min)||0) && v.rsi <= (num(f.max)||100);
        case "mfi": return num(v.mfi)!==null && v.mfi >= (num(f.min)||0) && v.mfi <= (num(f.max)||100);
        case "macd": return num(v.macdHistogram)!==null && (f.direction==="negative" ? v.macdHistogram<0 : v.macdHistogram>0);
        default: return true;
      }
    }));
  }
  // این تابع فقط صحت دسترسی مرورگر را می‌آزماید؛ دریافت موفق، صحت معنایی داده را تضمین نمی‌کند.
  async function testSource(url) {
    try {
      const response=await fetch(url,{method:"GET",mode:"cors",cache:"no-store"});
      return {ok:response.ok,status:response.status};
    } catch(error) {
      return {ok:false,error:"مرورگر اجازه دسترسی مستقیم نداد یا منبع پاسخگو نیست (احتمال CORS/شبکه)."};
    }
  }
  return {sma,ema,rsi,macd,mfi,analyzeHistory,scan,testSource};
})();
window.Boursid=Boursid;
