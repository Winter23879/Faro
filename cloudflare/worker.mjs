import { ApiError, get, library } from './libraries.mjs';
import catalog from '../src/main/resources/static/fallback/catalog.json';

const wall = 'https://wallhaven.cc/api/v1';
const categories = {all:'111', general:'100', anime:'010', people:'001'};
const ratios = {any:'',landscape:'16x9,16x10,3x2,4x3,5x4',ultrawide:'21x9,32x9,48x9',portrait:'9x16,10x16,9x18',square:'1x1'};
const resolutions = {hd:'1920x1080','4k':'3840x2160','5k':'5120x2880','8k':'7680x4320'};
const reserve = catalog.items.map(({tags,...item}) => ({
  piece:{...item,source:'local',resolution:`${item.width}x${item.height}`,
    thumbUrl:`/fallback/thumbs/${item.id}.jpg`,previewUrl:`/fallback/full/${item.id}.jpg`},
  tags:tags.map(name => ({name})),fallback:true,
}));
const presets = [
  ['deep-focus','Deep Focus','Dark backgrounds with space for your icons.','','all','any','000000'],
  ['open-road','Open Road','Mountains, coastlines and long empty highways.','landscape','general','landscape'],
  ['soft-light','Soft Light','Pale tones for a bright room.','','all','any','ffffff'],
  ['after-hours','After Hours','City lights and neon reflections.','city night','all','landscape'],
  ['quiet-type','Quiet Type','Minimal compositions with room to breathe.','minimal','general','landscape'],
  ['ink-and-frame','Ink & Frame','A selection of anime backgrounds.','','anime','any'],
];

function summary(i) {
  return {id:i.id,source:'wallhaven',resolution:i.resolution,width:i.dimension_x,height:i.dimension_y,
    category:i.category,colors:i.colors,ratio:i.ratio,views:i.views,favorites:i.favorites,fileSize:i.file_size,
    fileType:i.file_type,createdAt:i.created_at,thumbUrl:i.thumbs?.large || i.path,previewUrl:i.path,pageUrl:i.url};
}

async function search({q='',category='all',ratio='any',res='4k',color='',sort=q?'relevance':'toplist',
  range='1M',seed='',page=1,source='wallhaven'}) {
  page = Number(page);
  if (!Number.isInteger(page) || page<1 || page>50000 || q.length>100) throw new ApiError(400,'Invalid page or search.');
  if (source !== 'wallhaven') return library(source,q,page);
  if (!Object.hasOwn(categories,category) || !Object.hasOwn(ratios,ratio) || !Object.hasOwn(resolutions,res)
    || !['toplist','date_added','favorites','views','relevance','random'].includes(sort)
    || !['1d','3d','1w','1M','3M','6M','1y'].includes(range) || (color && !/^[a-f0-9]{6}$/i.test(color)))
    throw new ApiError(400,'Invalid filter.');
  const atleast = ratio==='portrait' ? resolutions[res].split('x').reverse().join('x') : resolutions[res];
  const params = {categories:categories[category],purity:'100',sorting:sort,order:'desc',atleast,page};
  if (q) params.q=q;
  if (color) params.colors=color;
  if (ratios[ratio]) params.ratios=ratios[ratio];
  if (sort==='toplist') params.topRange=range;
  if (sort==='random') params.seed=/^[\da-z]{6}$/i.test(seed) ? seed : crypto.randomUUID().slice(0,6);
  try {
    const {data,meta} = await get(`${wall}/search`,params);
    return {items:data.filter(i=>i.purity==='sfw').map(summary),page,total:meta.total,perPage:meta.per_page,
      lastPage:meta.last_page,seed:meta.seed || params.seed,fallback:false};
  } catch (error) {
    console.warn({event:'search_fallback',reason:error.message});
    const matches = reserve.filter(r => (category==='all' || category===r.piece.category)
      && [r.piece.title,...r.tags.map(t=>t.name)].join(' ').toLowerCase().includes(q.toLowerCase()));
    const items = (matches.length ? matches : reserve).map(r=>r.piece);
    return {items:page===1 ? items : [],total:items.length,perPage:items.length,page,lastPage:1,fallback:true};
  }
}

async function detail(id) {
  const local = reserve.find(r=>r.piece.id===id);
  if (local) return local;
  if (/^(nasa|commons|bing)-[\w.~-]{1,120}$/.test(id)) {
    const dash = id.indexOf('-');
    return library(id.slice(0,dash),'',1,id.slice(dash+1));
  }
  if (!/^[a-z0-9]{6}$/i.test(id)) throw new ApiError(404,'Image not found.');
  const {data} = await get(`${wall}/w/${id}`,{},3600);
  if (data.purity!=='sfw') throw new ApiError(404,'Image not found.');
  return {piece:summary(data),tags:(data.tags || []).filter(t=>t.purity==='sfw'),
    uploader:data.uploader?.username,sourceUrl:data.source,fallback:false};
}

async function cover() {
  const result = await search({});
  const candidates = result.items.filter(i=>i.width>i.height).slice(0,8);
  const small = candidates.filter(i=>i.fileSize<=3000000);
  const pool = small.length ? small : candidates;
  const piece = pool[Math.floor(Date.now()/86400000)%pool.length] || reserve[0].piece;
  const record = await detail(piece.id).catch(()=>({tags:[]}));
  return {piece,tags:record.tags.slice(0,6).map(t=>t.name),fallback:piece.source==='local'};
}

function collections() {
  return Promise.all(presets.map(async ([key,title,blurb,q,category,ratio,color=''],index)=>{
    const preset = {q,category,ratio,color,res:'4k',sort:'toplist',range:'1y'};
    const result = await search(preset);
    return {key,title,blurb,preset,count:result.total,cover:result.items[0] || reserve[index].piece,fallback:result.fallback};
  }));
}

async function download(piece,env) {
  let file;
  if (piece.source==='local') {
    file = await env.ASSETS.fetch(new Request('https://assets.local'+piece.previewUrl));
  } else {
    const url = new URL(piece.previewUrl);
    const origins = ['https://w.wallhaven.cc','https://images-assets.nasa.gov','https://upload.wikimedia.org','https://www.bing.com'];
    if (!origins.includes(url.origin)) throw new ApiError(502,'Unexpected file host.');
    file = await fetch(url,{redirect:'manual',headers:{'User-Agent':'Faro/1.0 (https://github.com/Winter23879/Faro)'}});
  }
  const type = file.headers.get('content-type')?.split(';')[0];
  if (!file.ok || !/^image\/(jpeg|png|webp|avif|gif)$/.test(type)) throw new ApiError(502,'Image unavailable.');
  const ext = type==='image/jpeg' ? 'jpg' : type.slice(6);
  return new Response(file.body,{headers:{'content-type':type,'cache-control':'no-store',
    'content-disposition':`attachment; filename="faro-${piece.id}-${piece.width}x${piece.height}.${ext}"`}});
}

export default {
  async fetch(request,env,ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    try {
      if (request.method!=='GET') throw new ApiError(405,'GET required.');
      if (path==='/api/health') return Response.json({service:'faro',status:'ok',time:new Date()});
      const match = path.match(/^\/api\/wallpapers\/([\w.~-]{1,130})(\/file)?$/);
      if (match?.[2]) return await download((await detail(match[1])).piece,env);
      const cacheable = !url.search && (path==='/api/cover' || path==='/api/collections');
      if (cacheable) {
        const hit = await caches.default.match(request);
        if (hit) return hit;
      }
      let data;
      if (path==='/api/cover') data=await cover();
      else if (path==='/api/collections') data=await collections();
      else if (path==='/api/wallpapers') data=await search(Object.fromEntries(url.searchParams));
      else if (match) data=await detail(match[1]);
      else throw new ApiError(404,'Not found.');
      const fallback = Array.isArray(data) ? data.some(c=>c.fallback) : data.fallback;
      const response = Response.json(data,{headers:{'cache-control':fallback ? 'no-store' : `public, max-age=${cacheable?900:60}`}});
      if (cacheable && !fallback) ctx.waitUntil(caches.default.put(request,response.clone()));
      return response;
    } catch (error) { return failure(error); }
  }
};

function failure(error) {
  const status = error.status || 503;
  if (status>=500) console.error({event:'api_failure',reason:error.message});
  return Response.json({status,code:status===404?'NOT_FOUND':status>=500?'UPSTREAM_UNAVAILABLE':'BAD_REQUEST',
    message:error.status ? error.message : 'The image library is unavailable. Please try again.'},{status});
}
