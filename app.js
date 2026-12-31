'use strict'
const $ = id => document.getElementById(id)
const grid = $('grid'), rows = $('rows')
const full = $('fullscreen'), root = document.documentElement
function syncFullscreen(){
  const active = document.fullscreenElement || document.webkitFullscreenElement
  full.title = active ? '退出全螢幕' : '全螢幕'
  full.setAttribute('aria-label', full.title)
  full.querySelector('path').setAttribute('d', active
    ? 'M3 9H9V3 M15 3V9H21 M3 15H9V21 M15 21V15H21'
    : 'M9 3H3V9 M15 3H21V9 M3 15V21H9 M21 15V21H15')
}
full.onclick = async () => {
  try {
    if(document.fullscreenElement || document.webkitFullscreenElement){
      await (document.exitFullscreen || document.webkitExitFullscreen).call(document)
    }else{
      await (root.requestFullscreen || root.webkitRequestFullscreen).call(root)
    }
  }catch{
    alert('瀏覽器未允許全螢幕，請使用瀏覽器的全螢幕功能。')
  }
}
document.addEventListener('fullscreenchange', syncFullscreen)
document.addEventListener('webkitfullscreenchange', syncFullscreen)
const zone = s => /^(TXF|VIXTWN|t00|\d{4,6}[A-Z]?)$/.test(s) ? 'Asia/Taipei' : 'America/New_York'
const clock = (timeZone, seconds=false) => new Intl.DateTimeFormat('en-GB',{
  timeZone,hour:'2-digit',minute:'2-digit',second:seconds?'2-digit':undefined,hourCycle:'h23'
})
const taipei=clock(zone('TXF'),true), eastern=clock(zone('TSM'),true)
function tick(){
  $('tw').textContent=taipei.format()
  $('us').textContent=eastern.format()
}
tick()
setInterval(tick,1000)
const numbers = new Intl.NumberFormat('en-US',{maximumFractionDigits:2})
const fmt = n => n == null ? '—' : numbers.format(n)
const chartClocks = {'Asia/Taipei':clock('Asia/Taipei'),'America/New_York':clock('America/New_York')}
const futuresTime=new Intl.DateTimeFormat('zh-TW',{
  timeZone:'Asia/Taipei',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
})
const signed = n => (n>0?'+':'')+fmt(n)
let config=[], quotes={}, sparks={}, editing=false, controller, timer, nextChart=0
let cards=[]
const statusEl=$('status')
function showStatus(message,warning=false,details=''){
  setText(statusEl,message)
  statusEl.classList.toggle('warning',warning)
  statusEl.title=details
}

function quoteStatus(){
  const missing=new Set()
  for(const {symbol} of config){
    if(quotes[symbol]?.price==null)missing.add(symbol)
  }
  if(!missing.size){
    const tx=quotes.TXF
    if(typeof tx?.time==='number'){
      const label=tx.marketStatus==='closed'?'收盤':'成交'
      showStatus('台指'+label+' '+taipei.format(tx.time*1000),false,
        tx.updatedAt?'伺服器取得報價 '+taipei.format(tx.updatedAt*1000):'台指期最後成交時間')
    }else if(tx?.daily){
      showStatus('台指日報 '+tx.time.slice(5).replace('-','/'))
    }else{
      showStatus('更新 '+taipei.format())
    }
    return
  }
  const symbols=[...missing]
  const label=symbols.length===1 && symbols[0].length<=8 ? symbols[0]+' ' : symbols.length+' 檔'
  showStatus(label+'暫缺',true,'暫缺報價：'+symbols.join('、'))
}
async function api(path,options={}){
  if(path==='config'){
    {
      try{
        const r=await fetch('/api/config',{credentials:'omit',signal:AbortSignal.timeout(6000)})
        if(r.ok){
          const config=await r.json()
          if(Array.isArray(config)&&config.length)return config
        }
      }catch{}
    }
    const data=await api('quotes').catch(()=>({}))
    const order=['TXF','^SOX','t00','2330','2454','2308','2317','2409','3481','^DJI','^GSPC','^IXIC','NVDA','TSM','ANT','^VIX','VIXTWN']
    return order.map(symbol=>({symbol,name:({'^SOX':'費半',t00:'加權指數',TXF:'台指期'})[symbol]||data[symbol]?.name||symbol,size:symbol==='TXF'?'l':'s'}))
  }
  const timeout=new AbortController()
  const abort=()=>timeout.abort()
  const limit=setTimeout(abort,25000)
  options.signal?.addEventListener('abort',abort,{once:true})
  try{
    if(options.method && options.method!=='GET')throw Error('唯讀')
    const res=await fetch('/api/'+path,{credentials:'omit',...options,signal:timeout.signal})
    if(!res.ok)throw Error('HTTP '+res.status)
    return await res.json()
  }finally{
    clearTimeout(limit)
    options.signal?.removeEventListener('abort',abort)
  }
}

// 密集走勢在同一像素欄保留最高、最低兩點及先後順序。原始取樣資料不變。
function chartPoints(points,x,width){
  if(points.length<=width*3)return points
  const samples=[points[0]]
  for(let i=1;i<points.length-1;){
    const column=Math.floor(x(points[i][0]))
    let low=i,high=i
    do{
      if(points[i][1]<points[low][1])low=i
      if(points[i][1]>points[high][1])high=i
      i++
    }while(i<points.length-1 && Math.floor(x(points[i][0]))===column)
    samples.push(points[Math.min(low,high)])
    if(low!==high)samples.push(points[Math.max(low,high)])
  }
  samples.push(points.at(-1))
  return samples
}

function plot(el,points,prev,big,s,i,w,h,sessionHigh,sessionLow){
  if(!w || !h) return
  if(!points?.length){
    if(big && s==='TXF' && sessionHigh!=null && sessionLow!=null){
      if(!el.querySelector('.empty-range')){
        el.innerHTML='<div class="empty-range">高 <span></span>　低 <span></span>　等待盤中取樣</div>'
      }
      const [high,low]=el.querySelectorAll('.empty-range>span')
      roll(high,sessionHigh)
      roll(low,sessionLow)
    }else{
      setText(el,s==='TXF'?'等待盤中取樣':'暫無走勢')
    }
    return
  }
  let high=-Infinity,low=Infinity
  for(const [,value] of points){
    high=Math.max(high,value)
    low=Math.min(low,value)
  }
  // 座標涵蓋整個盤別，折線保留實際取樣，不虛構高低點發生時間。
  const upper=sessionHigh??high
  const lower=sessionLow??low
  const hi=Math.max(high,upper,prev??high),lo=Math.min(low,lower,prev??low)
  const labelsVisible=big && h>=80 && w>=205
  const top=labelsVisible?17:4,bottom=h-(labelsVisible?32:5),left=4
  const right=w-(labelsVisible?Math.min(100,Math.max(w*.29,90)):5)
  const x=t=>left+(right-left)*(t-points[0][0])/(points.at(-1)[0]-points[0][0]||1)
  const y=v=>hi===lo?(top+bottom)/2:top+(bottom-top)*(hi-v)/(hi-lo)
  const path=chartPoints(points,x,right-left).map(([t,v])=>x(t).toFixed(1)+','+y(v).toFixed(1)).join(' ')
  const end=x(points.at(-1)[0]),id='shade'+i
  let labels=''
  if(labelsVisible){
    const time=s==='TXF' && right-left>125?taipei:chartClocks[zone(s)]
    for(let j=0;j<5;j++){
      const yy=top+(bottom-top)*j/4
      labels+='<path stroke="#303740" d="M4 '+yy+'H'+right+'"/>'
    }
    if(prev!=null) labels+='<path stroke="#a5adba" stroke-dasharray="5 5" d="M4 '+y(prev)+'H'+right+'"/>'
    const label=(xx,yy,a,t)=>'<text x="'+xx+'" y="'+yy+'" text-anchor="'+a+'">'+t+'</text>'
    labels+=label(left,h-3,'start',time.format(points[0][0]*1000))
      +label(right,h-3,'end',time.format(points.at(-1)[0]*1000))
  }
  let drawing=el.querySelector('.drawing')
  if(!drawing){
    drawing=document.createElement('div')
    drawing.className='drawing'
    el.replaceChildren(drawing)
  }
  if(labelsVisible){
    axisValue(el,'axis-high',upper,y(upper)-4)
    axisValue(el,'axis-low',lower,Math.max(y(lower),y(upper)+14))
  }else{
    el.querySelectorAll('.axis-value').forEach(label=>label.remove())
  }
  drawing.innerHTML='<svg style="font:12px var(--mono),Microsoft JhengHei,sans-serif" fill="#aebac9"><defs><linearGradient id="'+id+'" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".18"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>'+labels+
    '<polygon points="'+left+','+bottom+' '+path+' '+end+','+bottom+'" fill="url(#'+id+')"/>'+
    '<polyline points="'+path+'" stroke="currentColor" stroke-width="'+(big?2.2:1.7)+'" fill="none" stroke-linejoin="round"/>'+
    '<circle cx="'+end+'" cy="'+y(points.at(-1)[1])+'" r="3" fill="currentColor"/></svg>'
}

function setText(el,value){
  if(el.textContent!==value)el.textContent=value
}

function samePoints(a,b){
  return a===b || (a?.length===b?.length && a!=null && b!=null &&
    a.every(([t,v],i)=>t===b[i][0] && v===b[i][1]))
}

function drawChart(card,resize=false){
  const {chart,symbol,index,big,width,height}=card
  if(!width || !height)return
  const q=quotes[symbol]||{}
  if(q.daily){
    if(!chart.querySelector('.daily-data')){
      chart.innerHTML='<div class="daily-data">期交所日報 <small></small>　高 <span></span>　低 <span></span></div>'
    }
    setText(chart.querySelector('small'),q.contract)
    const [high,low]=chart.querySelectorAll('.daily-data>span')
    roll(high,q.high)
    roll(low,q.low)
    card.drawn=null
    return
  }
  if(symbol==='VIXTWN' && q.closeOnly && !q.points?.length){
    setText(chart,'期交所收盤值')
    card.drawn=null
    return
  }
  let points=q.points??sparks[symbol]
  const futures=symbol==='TXF'
  if(futures && q.day && q.contract && points?.length){
    const midnight=Date.parse(q.day+'T00:00:00+08:00')/1000
    const night=q.contract.endsWith('-M')
    const start=midnight+(night?15:8.75)*3600
    const end=midnight+(night?29:13.75)*3600
    points=points.filter(([time])=>time>=start && time<=end)
  }
  const high=q.high
  const low=q.low
  const last=card.drawn
  if(!resize && last && last.prev===q.prev && last.high===high && last.low===low && samePoints(last.points,points))return
  plot(chart,points,q.prev,big,symbol,index,width,height,high,low)
  card.drawn={points,prev:q.prev,high,low}
}

// 由瀏覽器提供繪圖尺寸，避免每次報價更新都強制計算整頁排版。
const chartObserver=new ResizeObserver(entries=>{
  for(const {target,contentRect} of entries){
    const card=cards[target.dataset.index]
    if(card?.chart!==target)continue
    card.width=contentRect.width
    card.height=contentRect.height
    drawChart(card,true)
  }
})

const priceFormat={maximumFractionDigits:2}
const motionPreference=window.matchMedia('(prefers-reduced-motion: reduce)')

const signedFormat={...priceFormat,signDisplay:'exceptZero'}
const fixedFormat={minimumFractionDigits:2,maximumFractionDigits:2}
const percentageFormat={...fixedFormat,style:'percent',signDisplay:'exceptZero'}
const formatters=new Map([priceFormat,signedFormat,fixedFormat,percentageFormat].map(
  options=>[options,new Intl.NumberFormat('en-US',options)]
))

function roll(el,amount,format=priceFormat,series=''){
  const valid=Number.isFinite(amount)
  if(!valid || !window.customElements?.get('number-flow')){
    setText(el,valid?formatters.get(format).format(amount):'—')
    return
  }
  let flow=el.firstElementChild
  if(!flow || flow.format!==format){
    flow=document.createElement('number-flow')
    flow.format=format
    flow.locales='en-US'
    flow.transformTiming={duration:480,easing:'cubic-bezier(.2,.75,.25,1)'}
    flow.spinTiming=flow.transformTiming
    flow.opacityTiming={duration:240,easing:'ease-out'}
    el.replaceChildren(flow)
  }
  if(flow.value!==amount){
    flow.animated=flow.value!=null && flow.series===series &&
      !motionPreference.matches && !document.hidden
    try{
      flow.update(amount)
    }catch{
      el.textContent=formatters.get(format).format(amount)
    }
  }
  flow.series=series
  return flow
}

function axisValue(el,kind,value,y){
  let label=el.querySelector('.'+kind)
  if(!label){
    label=document.createElement('div')
    label.className='axis-value '+kind
    label.append(kind==='axis-high'?'高 ':'低 ',document.createElement('span'))
    el.append(label)
  }
  label.style.top=y+'px'
  roll(label.lastChild,value)
}

function buildCards(){
  chartObserver.disconnect()
  cards=config.map(({symbol,name,size},index)=>{
    const big=size==='l'
    const el=document.createElement('article')
    el.className=size
    el.innerHTML='<div class="inner"><div class="top"><strong></strong><small></small></div><div class="values number"><b></b><span></span></div>'+(big?'<div class="stats"></div>':'')+'<div class="plot"></div></div>'
    const change=el.querySelector('.values span')
    if(size!=='s')change.append(document.createElement('i'))
    change.append(document.createElement('i'))
    const stats=[]
    if(big && symbol==='TXF')el.querySelector('.stats').classList.add('futures')
    if(big){
      for(let j=0;j<(symbol==='TXF'?4:3);j++){
        const item=document.createElement('div')
        item.innerHTML='<small></small><span class="number"></span>'
        el.querySelector('.stats').append(item)
        stats.push(item)
      }
    }
    const chart=el.querySelector('.plot')
    chart.dataset.index=index
    chartObserver.observe(chart)
    return {symbol,name,size,index,big,el,stats,chart,
      title:el.querySelector('strong'),code:el.querySelector('.top small'),
      price:el.querySelector('b'),change:el.querySelector('.values span')}
  })
  grid.replaceChildren(...cards.map(card=>card.el))
}

function render(changed=null){
  if(editing)return
  for(const card of cards){
    const {el,symbol:s,name,size}=card
    if(changed instanceof Set && !changed.has(s))continue
    const q=quotes[s]||{}
    const d=q.price!=null && q.prev ? q.price-q.prev:null
    const value=fmt(q.price)
    el.style.setProperty('--line',d ? (d>0?'var(--up)':'var(--down)') : 'var(--muted)')
    // 保留小數位空間，避免價格在整數與小數間切換時改變字級。
    const capacity=Math.max(value.length,value.split('.')[0].length+(s==='TXF'?0:3))
    const fit=size==='s'?Math.min(15,89/capacity):Math.min(12,91/capacity)
    el.style.setProperty('--fit',fit+'cqw')
    setText(card.title,name||q.name||s)
    let code=q.contract||s
    if(s==='VIXTWN' && q.day){
      const day=q.day.slice(5).replace('-','/')
      code=q.closeOnly?day+' 收盤':(card.big?day+' ':'')+taipei.format(q.time*1000)
    }else if(q.daily)code=q.time+' 收盤'
    else if(card.big && s==='TXF' && typeof q.time==='number'){
      code+=(q.marketStatus==='closed'?' 收盤 ':'  ')+futuresTime.format(q.time*1000)
    }
    if(q.source==='Fugle')code=(q.transport==='websocket'?(streamLive?'即時 ':'快照 '):'富果 ')+code
    if(q.source==='TWSE')code='備援 '+code
    setText(card.code,code)
    const series=q.daily?'daily':q.contract||s
    card.flow=roll(card.price,q.price,s==='VIXTWN'?fixedFormat:priceFormat,series)
    if(size!=='s'){
      card.change.firstChild.hidden=d==null
      roll(card.change.firstChild,d,signedFormat,series)
    }
    roll(card.change.lastChild,d==null?null:d/q.prev,percentageFormat,series)
    if(card.big && s==='TXF'){
      const session=q.daily?'日盤':q.contract?.endsWith('-M')?'夜盤':q.contract?'日盤':''
      const date=value=>value?value.slice(5).replace('-','/'):''
      const fields=[
        [q.daily?'收盤價':'昨收',q.daily?q.price:q.prev,''],
        ['成交量',q.volume,session],
        ['未平倉量',q.openInterest,date(q.openInterestDate)],
        ['台指 VIX',q.taiwanVix,q.taiwanVixTime && !q.taiwanVixClose?chartClocks['Asia/Taipei'].format(q.taiwanVixTime*1000):date(q.taiwanVixDate)]
      ]
      card.stats.forEach((item,j)=>{
        const [label,value,detail]=fields[j]
        setText(item.firstChild,label)
        roll(item.lastChild,value,j===3?fixedFormat:priceFormat,series)
        item.firstChild.dataset.detail=detail
        item.title=[label,fmt(value),j===1||j===2?'口':'',detail].join(' ').trim()
      })
    }else if(card.big){
      const labels=['昨收','最高','最低']
      const values=[q.prev,q.high,q.low]
      card.stats.forEach((item,j)=>{
        setText(item.firstChild,labels[j])
        roll(item.lastChild,values[j],s==='VIXTWN'?fixedFormat:priceFormat,series)
      })
    }
    if(card.time!==q.time || !el.title){
      card.time=q.time
      el.title=q.time?'來源時間 '+(typeof q.time==='number'?new Date(q.time*1000).toLocaleString('zh-TW',{timeZone:zone(s)}):q.time):'尚無報價'
    }
    drawChart(card)
  }
}

function stop(){
  clearInterval(timer)
  controller?.abort()
}

let streamLive=false
function start(){
  streamLive=false
  stop()
  if(document.hidden || editing || !config.length)return
  controller=new AbortController()
  const {signal}=controller
  let stream
  signal.addEventListener('abort',()=>stream?.close())
  function syncStream(data){
    if(!Object.values(data).some(q=>q?.transport==='websocket')){
      streamLive=false
      stream?.close()
      stream=null
      return
    }
    if(stream || !window.EventSource)return
    stream=new EventSource('/api/stream')
    stream.onopen=()=>{if(!signal.aborted){streamLive=true;render()}}
    stream.onerror=()=>{if(!signal.aborted){streamLive=false;render()}}
    stream.onmessage=e=>{
      if(signal.aborted || e.target!==stream)return
      const changed=new Set()
      for(const [s,q] of Object.entries(JSON.parse(e.data))){
        if(!quotes[s] || quotes[s].tradeUs>q.tradeUs)continue
        quotes[s]=q
        changed.add(s)
      }
      if(changed.size)render(changed)
    }
  }
  let busy=false,loading=false
  async function refreshCharts(){
    loading=true
    const requested=Date.now()
    try{
      const data=await api('sparks',{signal})
      if(signal.aborted)return
      sparks=data
      for(const card of cards)drawChart(card)
      nextChart=requested+60000
    }catch{
      if(!signal.aborted)nextChart=0
    }finally{loading=false}
  }
  async function refresh(){
    if(signal.aborted)return
    if(busy)return
    busy=true
    try{
      const request=api('quotes',{signal})
      if(!loading && Date.now()>=nextChart)refreshCharts()
      const data=await request
      if(signal.aborted)return
      for(const [s,q] of Object.entries(data)){
        if(q?.transport==='websocket' && quotes[s]?.tradeUs>q.tradeUs)data[s]=quotes[s]
      }
      quotes=data
      syncStream(data)
      quoteStatus()
      render()
    }catch{
      if(!signal.aborted)showStatus(Object.keys(quotes).length?'連線失敗 · 舊資料':'連線失敗',true)
    }finally{busy=false}
  }
  refresh()
  timer=setInterval(refresh,10000)
}
document.addEventListener('visibilitychange',start)
window.addEventListener('online',start)
window.addEventListener('offline',()=>{
  stop()
  showStatus(Object.keys(quotes).length?'離線 · 舊資料':'離線',true)
})
function addRow({symbol='',name='',size='s'}={}){
  const row=document.createElement('div')
  row.className='row'
  row.innerHTML='<button class="handle" aria-label="拖動排序">⠿</button><input aria-label="名稱" maxlength="48"><input aria-label="代號" placeholder="代號" maxlength="20"><button data-size="s">小</button><button data-size="m">中</button><button data-size="l">大</button><button aria-label="刪除">×</button>'
  const [title,code]=row.querySelectorAll('input')
  title.value=name
  code.value=symbol
  title.placeholder=quotes[symbol]?.name||'自動名稱'
  code.oninput=()=>{title.value='';title.placeholder='自動名稱'}
  const buttons=row.querySelectorAll('[data-size]')
  function select(v){
    row.dataset.size=v
    buttons.forEach(b=>{
      b.classList.toggle('active',b.dataset.size===v)
      b.setAttribute('aria-pressed',String(b.dataset.size===v))
    })
  }
  select(size)
  buttons.forEach(b=>b.onclick=()=>select(b.dataset.size))
  row.lastChild.onclick=()=>row.remove()
  const handle=row.firstChild
  row.onpointerdown=e=>{
    if(e.button!==0 || (e.target!==handle && e.target!==row))return
    e.preventDefault()
    rows.setPointerCapture(e.pointerId)
    row.classList.add('drag')
    rows.onpointermove=ev=>{
      const y=ev.clientY
      if(y<85||y>innerHeight-50)window.scrollBy(0,y<85?-22:22)
      const other=document.elementFromPoint(ev.clientX,y)?.closest('.row')
      if(!other||other===row)return
      if(row.compareDocumentPosition(other)&Node.DOCUMENT_POSITION_FOLLOWING)other.after(row)
      else other.before(row)
    }
    rows.onlostpointercapture=()=>{
      row.classList.remove('drag')
      rows.onpointermove=null
    }
  }
  rows.append(row)
  return code
}
const provider=$('provider')
const keyInput=$('marketKey')
const keyForm=$('keyForm')
keyForm.addEventListener('submit',e=>{e.preventDefault();e.stopImmediatePropagation()},true)
$('transport').hidden=location.protocol==='https:'
function readKeyState(){
  $('keyState').textContent='試作版唯讀，沿用原站訂閱'
  for(const el of keyForm.querySelectorAll('input,button')) el.disabled=true
  $('liveSave').disabled=true
}
provider.ontoggle=()=>{if(!provider.open)keyInput.value=''}

function mode(on){
  if(keyForm.inert)return
  if(on)readKeyState()
  else{
    provider.open=false
    keyInput.value=''
  }
  editing=on
  grid.hidden=on
  $('editor').hidden=!on
  $('edit').hidden=on
  if(on){
    stop()
    rows.replaceChildren()
    config.forEach(addRow)
  }else{
    start()
  }
}
$('edit').onclick=()=>mode(true)
$('cancel').onclick=()=>mode(false)
$('add').onclick=()=>addRow().focus()
$('addVix').onclick=()=>{
  const existing=Array.from(rows.children).find(row=>
    row.querySelectorAll('input')[1].value.trim().toUpperCase()==='VIXTWN')
  if(existing){
    existing.querySelector('input').focus()
    return
  }
  if(rows.children.length>=24){
    alert('已達 24 個板塊，請先移除一個。')
    return
  }
  addRow({symbol:'VIXTWN',name:'台指 VIX',size:'s'}).focus()
}
$('save').onclick=async()=>{
  const items=Array.from(rows.children,row=>{
    const [name,code]=row.querySelectorAll('input')
    const s=code.value.trim().toUpperCase()
    return {symbol:s==='T00'?'t00':s,name:name.value.trim(),size:row.dataset.size}
  })
  if(!items.length||items.length>24||items.some(i=>! /^(t00|\^?[A-Z0-9][A-Z0-9.=-]{0,19})$/.test(i.symbol))){
    alert('請保留 1 至 24 個板塊，並填入有效代號。')
    return
  }
  $('editor').inert=true
  $('save').disabled=true
  try{
    localStorage.setItem('trialLayout',JSON.stringify(items))
    config=items
    nextChart=0
    buildCards()
    mode(false)
    render()
  }catch{alert('儲存失敗，請確認瀏覽器允許儲存。')}
  finally{
    $('editor').inert=false
    $('save').disabled=false
  }
}
async function init(){
  try{
    config=JSON.parse(localStorage.getItem('trialLayout')||'null')||await api('config')
    buildCards()
    render()
    $('edit').disabled=false
    start()
  }catch{
    showStatus('設定讀取失敗',true)
    setTimeout(init,10000)
  }
}
$('edit').disabled=true
init()

if (window.isSecureContext && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(console.warn);
}

/* number-flow@0.6.2 | bundled from dist/index.mjs with esbuild --bundle --minify --target=es2020 --format=iife
MIT License

Copyright (c) 2024 Maxwell Barvian

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
try{
(()=>{var u=!0;var q=globalThis.process?.env?.NODE_ENV,st=q&&!q.toLowerCase().startsWith("prod");var nt=String.raw,V=String.raw,J=u&&(()=>{try{document.createElement("div").animate({opacity:0},{easing:"linear(0, 1)"})}catch{return!1}return!0})(),G=u&&typeof CSS<"u"&&CSS.supports&&CSS.supports("line-height","mod(1,1)"),A=u&&typeof matchMedia<"u"?matchMedia("(prefers-reduced-motion: reduce)"):null,b="--_number-flow-d-opacity",R="--_number-flow-d-width",w="--_number-flow-dx",T="--_number-flow-d",K=(()=>{try{return CSS.registerProperty({name:b,syntax:"<number>",inherits:!1,initialValue:"0"}),CSS.registerProperty({name:w,syntax:"<length>",inherits:!0,initialValue:"0px"}),CSS.registerProperty({name:R,syntax:"<number>",inherits:!1,initialValue:"0"}),CSS.registerProperty({name:T,syntax:"<number>",inherits:!0,initialValue:"0"}),!0}catch{return!1}})(),k="round(nearest, calc(var(--number-flow-mask-height, 0.25em) / 2), 1px)",m=`calc(${k} * 2)`,D="var(--number-flow-mask-width, 0.5em)",g=`calc(${D} / var(--scale-x))`,S="#000 0, transparent 71%",U=V`:host{display:inline-block;direction:ltr;white-space:nowrap;isolation:isolate;line-height:1}.number,.number__inner{display:inline-block;transform-origin:left top}:host([data-will-change]) :is(.number,.number__inner,.section,.digit,.digit__num,.symbol){will-change:transform}.number{--scale-x:calc(1 + var(${R}) / var(--width));transform:translateX(var(${w})) scaleX(var(--scale-x));margin:0 calc(-1 * ${D});position:relative;-webkit-mask-image:linear-gradient(to right,transparent 0,#000 ${g},#000 calc(100% - ${g}),transparent ),linear-gradient(to bottom,transparent 0,#000 ${m},#000 calc(100% - ${m}),transparent 100% ),radial-gradient(at bottom right,${S}),radial-gradient(at bottom left,${S}),radial-gradient(at top left,${S}),radial-gradient(at top right,${S});-webkit-mask-size:100% calc(100% - ${m} * 2),calc(100% - ${g} * 2) 100%,${g} ${m},${g} ${m},${g} ${m},${g} ${m};-webkit-mask-position:center,center,top left,top right,bottom right,bottom left;-webkit-mask-repeat:no-repeat}.number__inner{padding:${k} ${D};transform:scaleX(calc(1 / var(--scale-x))) translateX(calc(-1 * var(${w})))}:host > :not(.number){z-index:5}.section,.symbol{display:inline-block;position:relative;isolation:isolate}.section::after{content:'\200b';display:inline-block}.section--justify-left{transform-origin:center left}.section--justify-right{transform-origin:center right}.section > [inert],.symbol > [inert]{margin:0 !important;position:absolute !important;z-index:-1}.digit{display:inline-block;position:relative;--c:var(--current) + var(${T})}.digit__num,.number .section::after{padding:${k} 0}.digit__num{display:inline-block;--offset-raw:mod(var(--length) + var(--n) - mod(var(--c),var(--length)),var(--length));--offset:calc( var(--offset-raw) - var(--length) * round(down,var(--offset-raw) / (var(--length) / 2),1) );--y:clamp(-100%,var(--offset) * 100%,100%);transform:translateY(var(--y))}.digit__num[inert]{position:absolute;top:0;left:50%;transform:translateX(-50%) translateY(var(--y))}.digit:not(.is-spinning) .digit__num[inert]{display:none}.symbol__value{display:inline-block;mix-blend-mode:plus-lighter;white-space:pre}.section--justify-left .symbol > [inert]{left:0}.section--justify-right .symbol > [inert]{right:0}.animate-presence{opacity:calc(1 + var(${b}))}`,Q=u&&typeof HTMLElement<"u"?HTMLElement:class{},W=V`:host{display:inline-block;direction:ltr;white-space:nowrap;line-height:1}span{display:inline-block}:host([data-will-change]) span{will-change:transform}.number,.digit{padding:${k} 0}.symbol{white-space:pre}`,at=s=>`<span class="${s.type==="integer"||s.type==="fraction"?"digit":"symbol"}" part="${s.type==="integer"||s.type==="fraction"?`digit ${s.type}-digit`:`symbol ${s.type}`}">${s.value}</span>`,C=(s,t)=>`<span part="${t}">${s.reduce((e,i)=>e+at(i),"")}</span>`,O=(s="")=>V`:where(number-flow${s}){line-height:1}number-flow${s} > span{font-kerning:none;display:inline-block;padding:${m} 0}`,B=(s,{nonce:t,elementSuffix:e}={})=>nt`<template shadowroot="open" shadowrootmode="open"
			><style${t?` nonce="${t}"`:""}>${W}</style
			><span role="img" aria-label="${s.valueAsString}"
				>${C(s.pre,"left")}<span part="number" class="number"
					>${C(s.integer,"integer")}${C(s.fraction,"fraction")}</span
				>${C(s.post,"right")}</span
			></template
		><style${t?` nonce="${t}"`:""}>${O(e)}</style
		><span>${s.valueAsString}</span>`;var rt=(s,t)=>s==null?t:t==null?s:Math.max(s,t),F=new WeakMap,tt={onUpdate(s,t,e){if(F.set(e,void 0),!e.computedTrend)return;let i=t.integer.concat(t.fraction).filter(a=>a.type==="integer"||a.type==="fraction"),n=s.integer.concat(s.fraction).filter(a=>a.type==="integer"||a.type==="fraction"),o=i.find(a=>!n.find(h=>h.pos===a.pos&&h.value===a.value)),r=n.find(a=>!i.find(h=>a.pos===h.pos&&a.value===h.value));F.set(e,rt(o?.pos,r?.pos))},getDelta(s,t,e){let i=s-t,n=F.get(e.flow);if(!i&&n!=null&&n>=e.pos)return e.length*e.flow.computedTrend}};var f=(s,t,e)=>{let i=document.createElement(s),[n,o]=Array.isArray(t)?[void 0,t]:[t,e];return n&&Object.assign(i,n),o?.forEach(r=>i.appendChild(r)),i},ot=(s,t)=>{var e;return t==="left"?s.offsetLeft:(((e=s.offsetParent instanceof HTMLElement?s.offsetParent:null)==null?void 0:e.offsetWidth)??0)-s.offsetWidth-s.offsetLeft},lt=s=>s.offsetWidth>0&&s.offsetHeight>0,et=(s,t)=>{u&&typeof HTMLElement<"u"&&typeof customElements<"u"&&!customElements.get(s)&&customElements.define(s,t)};function ht(s,t,{reverse:e=!1}={}){let i=s.length;for(let n=e?i-1:0;e?n>=0:n<i;e?n--:n++)t(s[n],n)}function z(s,t,e,i){let n=t.formatToParts(s);e&&n.unshift({type:"prefix",value:e}),i&&n.push({type:"suffix",value:i});let o=[],r=[],a=[],h=[],c={},d=p=>`${p}:${c[p]=(c[p]??-1)+1}`,v="",y=!1,_=!1;for(let p of n){v+=p.value;let l=p.type==="minusSign"||p.type==="plusSign"?"sign":p.type;l==="integer"?(y=!0,r.push(...p.value.split("").map(L=>({type:l,value:parseInt(L)})))):l==="group"?r.push({type:l,value:p.value}):l==="decimal"?(_=!0,a.push({type:l,value:p.value,key:d(l)})):l==="fraction"?a.push(...p.value.split("").map(L=>({type:l,value:parseInt(L),key:d(l),pos:-1-c[l]}))):(y||_?h:o).push({type:l,value:p.value,key:d(l)})}let Z=[];for(let p=r.length-1;p>=0;p--){let l=r[p];Z.unshift(l.type==="integer"?{...l,key:d(l.type),pos:c[l.type]}:{...l,key:d(l.type)})}return{pre:o,integer:Z,fraction:a,post:h,valueAsString:v,value:typeof s=="string"?parseFloat(s):s}}var I=G&&J&&K,$=class extends Q{constructor(){super(),this.created=!1,this.batched=!1,this._preUpdated=!1;let{animated:t,...e}=this.constructor.defaultProps;this._animated=this.computedAnimated=t,Object.assign(this,e)}get animated(){return this._animated}set animated(t){var e;this.animated!==t&&(this._animated=t,(e=this.shadowRoot)==null||e.getAnimations().forEach(i=>i.finish()))}set data(t){var e,i;if(t==null||t===this._data)return;let{pre:n,integer:o,fraction:r,post:a,value:h}=t;if(this.created){let c=this._data;this._data=t,this.computedTrend=typeof this.trend=="function"?this.trend(c.value,h):this.trend,this.computedAnimated=I&&this._animated&&(!this.respectMotionPreference||!((e=A)!=null&&e.matches))&&lt(this)&&this.ownerDocument.visibilityState==="visible",(i=this.plugins)==null||i.forEach(d=>{var v;return(v=d.onUpdate)==null?void 0:v.call(d,t,c,this)}),this.batched||this.willUpdate(),this._pre.update(n),this._num.update({integer:o,fraction:r}),this._post.update(a),this.batched||this.didUpdate()}else{this._data=t,this.attachShadow({mode:"open"});try{this._internals??(this._internals=this.attachInternals()),this._internals.role="img"}catch{}let c=document.createElement("style");this.nonce&&(c.nonce=this.nonce),c.textContent=U,this.shadowRoot.appendChild(c),this._pre=new N(this,n,{justify:"right",part:"left"}),this.shadowRoot.appendChild(this._pre.el),this._num=new X(this,o,r),this.shadowRoot.appendChild(this._num.el),this._post=new N(this,a,{justify:"left",part:"right"}),this.shadowRoot.appendChild(this._post.el),this.created=!0}try{this._internals.ariaLabel=t.valueAsString}catch{}}willUpdate(){var t;this._preUpdated=I&&this._animated&&(!this.respectMotionPreference||!((t=A)!=null&&t.matches))&&this.ownerDocument.visibilityState==="visible",this._preUpdated&&(this._pre.willUpdate(),this._num.willUpdate(),this._post.willUpdate())}didUpdate(){if(!this.computedAnimated||!this._preUpdated)return;this._abortAnimationsFinish?this._abortAnimationsFinish.abort():this.dispatchEvent(new Event("animationsstart")),this._pre.didUpdate(),this._num.didUpdate(),this._post.didUpdate();let t=new AbortController;Promise.all(this.shadowRoot.getAnimations().map(e=>e.finished)).then(()=>{t.signal.aborted||(this.dispatchEvent(new Event("animationsfinish")),this._abortAnimationsFinish=void 0)}),this._abortAnimationsFinish=t}};$.defaultProps={transformTiming:{duration:900,easing:"linear(0,.005,.019,.039,.066,.096,.129,.165,.202,.24,.278,.316,.354,.39,.426,.461,.494,.526,.557,.586,.614,.64,.665,.689,.711,.731,.751,.769,.786,.802,.817,.831,.844,.856,.867,.877,.887,.896,.904,.912,.919,.925,.931,.937,.942,.947,.951,.955,.959,.962,.965,.968,.971,.973,.976,.978,.98,.981,.983,.984,.986,.987,.988,.989,.99,.991,.992,.992,.993,.994,.994,.995,.995,.996,.996,.9963,.9967,.9969,.9972,.9975,.9977,.9979,.9981,.9982,.9984,.9985,.9987,.9988,.9989,1)"},spinTiming:void 0,opacityTiming:{duration:450,easing:"ease-out"},animated:!0,trend:(s,t)=>Math.sign(t-s),respectMotionPreference:!0,plugins:void 0,digits:void 0};var X=class{constructor(t,e,i,{className:n,...o}={}){this.flow=t,this._integer=new M(t,e,{justify:"right",part:"integer"}),this._fraction=new M(t,i,{justify:"left",part:"fraction"}),this._inner=f("span",{className:"number__inner"},[this._integer.el,this._fraction.el]),this.el=f("span",{...o,part:"number",className:`number ${n??""}`},[this._inner])}willUpdate(){this._prevWidth=this.el.offsetWidth,this._prevLeft=this.el.getBoundingClientRect().left,this._integer.willUpdate(),this._fraction.willUpdate()}update({integer:t,fraction:e}){this._integer.update(t),this._fraction.update(e)}didUpdate(){let t=this.el.getBoundingClientRect();this._integer.didUpdate(),this._fraction.didUpdate();let e=this._prevLeft-t.left,i=this.el.offsetWidth,n=this._prevWidth-i;this.el.style.setProperty("--width",String(i)),this.el.animate({[w]:[`${e}px`,"0px"],[R]:[n,0]},{...this.flow.transformTiming,composite:"accumulate"})}},j=class{constructor(t,e,{justify:i,className:n,...o},r){this.flow=t,this.children=new Map,this.onCharRemove=h=>()=>{this.children.delete(h)},this.justify=i;let a=e.map(h=>this.addChar(h).el);this.el=f("span",{...o,className:`section section--justify-${i} ${n??""}`},r?r(a):a)}addChar(t,{startDigitsAtZero:e=!1,...i}={}){let n=t.type==="integer"||t.type==="fraction"?new E(this,t.type,e?0:t.value,t.pos,{...i,onRemove:this.onCharRemove(t.key)}):new H(this,t.type,t.value,{...i,onRemove:this.onCharRemove(t.key)});return this.children.set(t.key,n),n}unpop(t){t.el.removeAttribute("inert"),t.el.style.top="",t.el.style[this.justify]=""}pop(t){t.forEach(e=>{e.el.style.top=`${e.el.offsetTop}px`,e.el.style[this.justify]=`${ot(e.el,this.justify)}px`}),t.forEach(e=>{e.el.setAttribute("inert",""),e.present=!1})}addNewAndUpdateExisting(t){let e=new Map,i=new Map,n=this.justify==="left",o=n?"prepend":"append";if(ht(t,r=>{let a;this.children.has(r.key)?(a=this.children.get(r.key),i.set(r,a),this.unpop(a),a.present=!0):(a=this.addChar(r,{startDigitsAtZero:!0,animateIn:!0}),e.set(r,a)),this.el[o](a.el)},{reverse:n}),this.flow.computedAnimated){let r=this.el.getBoundingClientRect();e.forEach(a=>{a.willUpdate(r)})}e.forEach((r,a)=>{r.update(a.value)}),i.forEach((r,a)=>{r.update(a.value)})}willUpdate(){let t=this.el.getBoundingClientRect();this._prevOffset=t[this.justify],this.children.forEach(e=>e.willUpdate(t))}didUpdate(){let t=this.el.getBoundingClientRect();this.children.forEach(n=>n.didUpdate(t));let e=t[this.justify],i=this._prevOffset-e;i&&this.children.size&&this.el.animate({transform:[`translateX(${i}px)`,"none"]},{...this.flow.transformTiming,composite:"accumulate"})}},M=class extends j{update(t){let e=new Map;this.children.forEach((i,n)=>{t.find(o=>o.key===n)||e.set(n,i),this.unpop(i)}),this.addNewAndUpdateExisting(t),e.forEach(i=>{i instanceof E&&i.update(0)}),this.pop(e)}},N=class extends j{update(t){let e=new Map;this.children.forEach((i,n)=>{t.find(o=>o.key===n)||e.set(n,i)}),this.pop(e),this.addNewAndUpdateExisting(t)}},x=class{constructor(t,e,{onRemove:i,animateIn:n=!1}={}){this.flow=t,this.el=e,this._present=!0,this._remove=()=>{var o;this.el.remove(),(o=this._onRemove)==null||o.call(this)},this.el.classList.add("animate-presence"),this.flow.computedAnimated&&n&&this.el.animate({[b]:[-.9999,0]},{...this.flow.opacityTiming,composite:"accumulate"}),this._onRemove=i}get present(){return this._present}set present(t){if(this._present!==t){if(this._present=t,t?this.el.removeAttribute("inert"):this.el.setAttribute("inert",""),!this.flow.computedAnimated){t||this._remove();return}this.el.style.setProperty("--_number-flow-d-opacity",t?"0":"-.999"),this.el.animate({[b]:t?[-.9999,0]:[.999,0]},{...this.flow.opacityTiming,composite:"accumulate"}),t?this.flow.removeEventListener("animationsfinish",this._remove):this.flow.addEventListener("animationsfinish",this._remove,{once:!0})}}},P=class extends x{constructor(t,e,i,n){super(t.flow,i,n),this.section=t,this.value=e,this.el=i}},E=class extends P{constructor(t,e,i,n,o){var r,a;let h=(((a=(r=t.flow.digits)==null?void 0:r[n])==null?void 0:a.max)??9)+1,c=Array.from({length:h}).map((v,y)=>{let _=f("span",{className:"digit__num"},[document.createTextNode(String(y))]);return y!==i&&_.setAttribute("inert",""),_.style.setProperty("--n",String(y)),_}),d=f("span",{part:`digit ${e}-digit`,className:"digit"},c);d.style.setProperty("--current",String(i)),d.style.setProperty("--length",String(h)),super(t,i,d,o),this.pos=n,this._onAnimationsFinish=()=>{this.el.classList.remove("is-spinning")},this._numbers=c,this.length=h}willUpdate(t){let e=this.el.getBoundingClientRect();this._prevValue=this.value;let i=e[this.section.justify]-t[this.section.justify],n=e.width/2;this._prevCenter=this.section.justify==="left"?i+n:i-n}update(t){this.el.style.setProperty("--current",String(t)),this._numbers.forEach((e,i)=>i===t?e.removeAttribute("inert"):e.setAttribute("inert","")),this.value=t}didUpdate(t){let e=this.el.getBoundingClientRect(),i=e[this.section.justify]-t[this.section.justify],n=e.width/2,o=this.section.justify==="left"?i+n:i-n,r=this._prevCenter-o;r&&this.el.animate({transform:[`translateX(${r}px)`,"none"]},{...this.flow.transformTiming,composite:"accumulate"});let a=this.getDelta();a&&(this.el.classList.add("is-spinning"),this.el.animate({[T]:[-a,0]},{...this.flow.spinTiming??this.flow.transformTiming,composite:"accumulate"}),this.flow.addEventListener("animationsfinish",this._onAnimationsFinish,{once:!0}))}getDelta(){var t;if(this.flow.plugins)for(let n of this.flow.plugins){let o=(t=n.getDelta)==null?void 0:t.call(n,this.value,this._prevValue,this);if(o!=null)return o}let e=this.value-this._prevValue,i=this.flow.computedTrend||Math.sign(e);return i<0&&this.value>this._prevValue?this.value-this.length-this._prevValue:i>0&&this.value<this._prevValue?this.length-this._prevValue+this.value:e}},H=class extends P{constructor(t,e,i,n){let o=f("span",{className:"symbol__value",textContent:i});super(t,i,f("span",{part:`symbol ${e}`,className:"symbol"},[o]),n),this.type=e,this._children=new Map,this._onChildRemove=r=>()=>{this._children.delete(r)},this._children.set(i,new x(this.flow,o,{onRemove:this._onChildRemove(i)}))}willUpdate(t){if(this.type==="decimal")return;let e=this.el.getBoundingClientRect();this._prevOffset=e[this.section.justify]-t[this.section.justify]}update(t){if(this.value!==t){let e=this._children.get(this.value);e&&(e.present=!1);let i=this._children.get(t);if(i)i.present=!0;else{let n=f("span",{className:"symbol__value",textContent:t});this.el.appendChild(n),this._children.set(t,new x(this.flow,n,{animateIn:!0,onRemove:this._onChildRemove(t)}))}}this.value=t}didUpdate(t){if(this.type==="decimal")return;let e=this.el.getBoundingClientRect()[this.section.justify]-t[this.section.justify],i=this._prevOffset-e;i&&this.el.animate({transform:[`translateX(${i}px)`,"none"]},{...this.flow.transformTiming,composite:"accumulate"})}};var it=s=>[W,O(s),U];var Dt=it(),pt="number-flow-connect",ct="number-flow-update",Vt=(s,{locales:t,format:e,numberPrefix:i,numberSuffix:n,nonce:o}={})=>{let r=z(s,new Intl.NumberFormat(t,e),i,n);return B(r,{nonce:o})},Y=class extends ${constructor(){super(...arguments),this.connected=!1}connectedCallback(){this.connected=!0,this.dispatchEvent(new Event(pt,{bubbles:!0}))}disconnectedCallback(){this.connected=!1}get value(){return this._value}update(t){(!this._formatter||this._prevFormat!==this.format||this._prevLocales!==this.locales)&&(this._formatter=new Intl.NumberFormat(this.locales,this.format),this._prevFormat=this.format,this._prevLocales=this.locales),t!=null&&(this._value=t),this.dispatchEvent(new Event(ct,{bubbles:!0})),this.data=z(this._value,this._formatter,this.numberPrefix,this.numberSuffix)}};et("number-flow",Y);})();
}catch(error){console.warn("NumberFlow unavailable",error)}
