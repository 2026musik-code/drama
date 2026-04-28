const fs = require('fs');
const d = fs.readFileSync('dracinema-home.txt', 'utf8');
const titles = [...d.matchAll(/text-center\\",\\"children\\":\\"([^\\"]+)\\"/g)].map(m => m[1]);
const urls = [...d.matchAll(/href=\\"(\/play\/[^\\"]+)\\"/g)].map(m => m[1]);
const posters = [...d.matchAll(/imageSrcSet=\\"([^\\" ]+)[^\\"]+\\"/g)].map(m => decodeURIComponent(m[1].replace('https://core.mebilu.com/images?url=', '')));

let items = [];
for (let i = 0; i < Math.min(urls.length, 24); i++) {
   if (urls[i] && titles[i] && posters[i]) {
     items.push({
       title: titles[i].replace(/\\\\/g, ''),
       url: `https://www.dracinema.com${urls[i].replace(/\\\\/g, '')}`,
       poster: posters[i].replace(/\\\\/g, '')
     })
   }
}
console.log(JSON.stringify(items.slice(0,2), null, 2));