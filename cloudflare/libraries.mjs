const commons = 'https://commons.wikimedia.org/w/api.php';
const bing = 'https://www.bing.com';
const topics = 'mountains landscapes waterfalls lakes forests beaches sunsets sunrises clouds bridges volcanoes islands skylines castles'.split(' ');
const size = 24;

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function get(endpoint, params = {}, ttl = 600) {
  const url = new URL(endpoint);
  url.search = new URLSearchParams(params);
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Faro/1.0 (https://github.com/Winter23879/Faro)', Accept: 'application/json' },
    signal: AbortSignal.timeout(12000),
    cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': ttl, '400-599': -1 } },
  });
  if (response.status === 404) throw new ApiError(404, 'Image not found.');
  if (!response.ok) throw new Error(`${url.hostname}: ${response.status}`);
  const data = await response.json();
  if (data.error) throw new Error(`${url.hostname}: library unavailable`);
  return data;
}

function image(source, key, title, width, height, fileSize, thumbUrl, previewUrl, pageUrl, uploader, createdAt) {
  return {piece: {
    id: `${source}-${key}`, source, title, width, height, resolution: `${width}x${height}`,
    fileSize, thumbUrl, previewUrl, pageUrl, createdAt, category: 'general',
    fileType: /\.png$/i.test(previewUrl) ? 'image/png' : 'image/jpeg',
  }, uploader, tags: [], fallback: false};
}

async function nasa(q, page, id) {
  const {collection} = await get('https://images-api.nasa.gov/search', {
    media_type: 'image', page_size: size, page, ...(id ? { nasa_id:id } : { q:q || 'nebula' }),
  });
  const records = [];
  for (const entry of collection.items) {
    const meta = entry.data[0];
    const key = meta.nasa_id;
    if (!/^[\w.-]{1,120}$/.test(key)) continue;
    const files = (entry.links || []).filter(f => f.width && f.height &&
      /^https:\/\/images-assets\.nasa\.gov\/.*\.(jpe?g|png)$/i.test(f.href)).sort((a,b) => b.width-a.width);
    if (!files.length) continue;
    const best = files[0];
    const thumb = files.find(f => f.href.includes('~small.')) || files.at(-1);
    records.push(image('nasa',key,meta.title,best.width,best.height,best.size,thumb.href,best.href,
      `https://images.nasa.gov/details/${key}`,meta.secondary_creator || `NASA / ${meta.center || ''}`,meta.date_created));
  }
  return {records,total:collection.metadata.total_hits};
}

async function wikimedia(q, page, id) {
  const base = {action:'query',format:'json',formatversion:2};
  let ids = [id];
  if (!id) {
    const topic = q || 'mountains';
    if (!topics.includes(topic)) throw new ApiError(400,'Choose a Commons topic.');
    const {query} = await get(commons,{...base,list:'categorymembers',cmtype:'file',cmlimit:500,
      cmtitle:`Category:Featured pictures of ${topic}`},43200);
    ids = query.categorymembers.filter(m => /\.jpe?g$/i.test(m.title)).map(m => m.pageid);
  }
  const batch = ids.slice((page-1)*size,page*size);
  if (!batch.length) return {records:[],total:ids.length};
  const {query} = await get(commons,{...base,prop:'imageinfo',iiprop:'url|size|extmetadata',
    iiurlwidth:500,iiextmetadatafilter:'Artist|LicenseShortName',pageids:batch.join('|')},3600);
  const records = [];
  for (const entry of query.pages) {
    const info = entry.imageinfo?.[0];
    if (!info?.thumburl || !/\.jpe?g$/i.test(entry.title)) continue;
    const meta = info.extmetadata || {};
    const artist = (meta.Artist?.value || 'See file page').replace(/<[^>]*>/g,'').replaceAll('&amp;','&').trim();
    records.push(image('commons',entry.pageid,entry.title.slice(5).replace(/\.jpe?g$/i,''),info.width,
      info.height,info.size,info.thumburl,info.url,info.descriptionurl,`${artist} · ${meta.LicenseShortName?.value || 'See licence'}`));
  }
  return {records,total:ids.length};
}

async function daily(id) {
  const {images} = await get(`${bing}/HPImageArchive.aspx`,{format:'js',idx:0,n:8,mkt:'en-US'},3600);
  const records = images.filter(i => i.wp && /^\/th\?id=OHR\.[\w~-]+$/.test(i.urlbase)).map(i => {
    const base = bing+i.urlbase;
    return image('bing',i.urlbase.slice(7),i.title,1920,1080,0,base+'_640x360.jpg',
      base+'_1920x1080.jpg',i.copyrightlink,i.copyright);
  });
  if (id && /^OHR\.[\w~-]+$/.test(id) && !records.some(r => r.piece.id === `bing-${id}`)) {
    const base = `${bing}/th?id=${id}`;
    records.push(image('bing',id,'Bing Wallpaper',1920,1080,0,base+'_640x360.jpg',
      base+'_1920x1080.jpg',base+'_1920x1080.jpg','Bing Wallpaper'));
  }
  return {records,total:records.length};
}

export async function library(source,q,page,id) {
  let result;
  switch (source) {
    case 'nasa': result = await nasa(q,page,id); break;
    case 'commons':
      if (id && !/^\d{1,12}$/.test(id)) throw new ApiError(404,'Image not found.');
      result = await wikimedia(q,page,id); break;
    case 'bing': result = await daily(id); break;
    default: throw new ApiError(400,'Unknown source.');
  }
  const {records,total} = result;
  if (id) {
    const item = records.find(r => r.piece.id === `${source}-${id}`);
    if (!item) throw new ApiError(404,'Image not found.');
    return item;
  }
  return {items:records.map(r => r.piece),page,total,perPage:size,
    lastPage:Math.min(416,Math.max(1,Math.ceil(total/size))),fallback:false};
}
