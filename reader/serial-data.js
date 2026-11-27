// Published serial chapters use persistent IDs, independent of their display order.
export function serialReading(data) {
  const volumes = new Map(data.volumes.map(v => [v.id, { id:v.id, title:v.title }]));
  let offset=0;
  return data.chapters.map(chapter=>{
    const item={id:chapter.id,serial:true,title:chapter.title,content:chapter.content,offset,
      volume:volumes.get(chapter.volume_id) || null,sourceIndex:chapter.source_index,
      legacyIndex:chapter.source_legacy_index};
    offset+=chapter.content.length;return item;
  });
}
