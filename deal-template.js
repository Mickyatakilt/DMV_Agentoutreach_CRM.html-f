/* One deal template (Nov 10 "DMV Buyers Deal Blast" design) used for BOTH the buyer email and the buyer web page.
   CRM: DealTemplate.email(deal, link) / DealTemplate.page(deal, link). Public page: DealTemplate.mount(el). */
(function(){
  var API = 'https://jwctfsapxrdzznjaaufo.supabase.co/functions/v1/';
  var LOGO = 'https://files.leadconnectorhq.com/file/6af34cda923b4bc1095d2a67/mestate-logo.png';
  var PHONE = '202-509-5722', TEL = '+12025095722', MAIL = 'contact@mestate.info';
  var FOOTER = "<!-- JV -->\n<tr><td align=\"center\" bgcolor=\"#f4f6f9\" style=\"background:#f4f6f9;padding:30px 24px;font-family:Arial,Helvetica,sans-serif;border-bottom:1px solid #dde2ea;\">\n<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"border:3px solid #22345f;border-radius:6px;background:#ffffff;\"><tr><td align=\"center\" style=\"padding:24px 18px;\">\n<div style=\"font-size:13px;letter-spacing:4px;color:#d9693a;font-weight:bold;\">JOINT VENTURE PARTNERS</div>\n<div style=\"font-family:Georgia,'Times New Roman',serif;font-size:22px;font-weight:bold;color:#22345f;line-height:1.3;margin:10px 0 18px;\">Wholesalers/Agents learn how to work with&nbsp;us</div>\n<a href=\"https://leads.mestate.info/mestate-jv-team-page\" target=\"_blank\" style=\"display:inline-block;background:#d9693a;color:#ffffff;font-size:17px;font-weight:bold;text-decoration:none;padding:16px 34px;border-radius:4px;border-bottom:4px solid #a9522a;\">Learn How to Partner With Us &rarr;</a>\n</td></tr></table>\n</td></tr>\n\n<!-- company band -->\n<tr><td align=\"center\" bgcolor=\"#22345f\" style=\"background:#22345f;padding:30px 36px 28px;font-family:Arial,Helvetica,sans-serif;text-align:center;\">\n<div style=\"font-family:Georgia,'Times New Roman',serif;font-size:20px;letter-spacing:3px;color:#ffffff;\">MESTATE</div>\n<div style=\"height:2px;width:40px;background:#d9693a;margin:12px auto 14px;line-height:2px;font-size:0;\">&nbsp;</div>\n<div style=\"font-size:14px;color:#dbe2ef;line-height:1.9;\">\n<a href=\"tel:+12025095722\" style=\"color:#ffffff;text-decoration:underline;\">202-509-5722</a> &nbsp;&#183;&nbsp; <a href=\"mailto:contact@mestate.info?subject=Property%20Inquiry\" style=\"color:#ffffff;text-decoration:underline;\">contact@mestate.info</a> &nbsp;&#183;&nbsp; <a href=\"https://www.mestate.info\" target=\"_blank\" style=\"color:#ffffff;text-decoration:underline;\">www.mestate.info</a>\n</div>\n<div style=\"margin-top:12px;\"><a href=\"https://www.instagram.com/_mestate/\" target=\"_blank\" style=\"text-decoration:none;color:#ffffff;font-size:14px;\"><img src=\"https://files.leadconnectorhq.com/file/6af34cda421749dec7a2d3bc/ig-icon.png\" alt=\"Instagram\" width=\"26\" height=\"26\" style=\"vertical-align:middle;border:0;border-radius:13px;\"> &nbsp;@_mestate</a></div>\n</td></tr>\n\n<!-- buyer requirements (compact, merged with fine print below) -->\n<tr><td bgcolor=\"#f4f6f9\" style=\"background:#f4f6f9;padding:22px 36px 0;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.6;color:#4a5260;text-align:center;\">\n<span style=\"font-size:10px;letter-spacing:2px;font-weight:bold;color:#22345f;\">BUYER REQUIREMENTS &amp; TRANSACTION TERMS</span><br>\n<b>Proof of Funds</b> on request or prior to contract &nbsp;&#183;&nbsp; <b>EMD</b> required, terms per transaction &nbsp;&#183;&nbsp; <b>Buyer pays</b> all closing costs, settlement &amp; transfer fees &nbsp;&#183;&nbsp; <b>Funding:</b> cash, hard money or private financing &nbsp;&#183;&nbsp; <b>Due diligence</b> on condition, value, repairs and comps is the buyer's responsibility.\n</td></tr>\n\n<!-- fine print -->\n<tr><td bgcolor=\"#f4f6f9\" style=\"background:#f4f6f9;padding:12px 36px 28px;font-family:Arial,Helvetica,sans-serif;font-size:10px;line-height:1.55;color:#7a8290;text-align:center;\">\n<div style=\"font-size:10px;letter-spacing:3px;font-weight:bold;color:#22345f;\">CONFIDENTIALITY &amp; TRANSACTION DISCLOSURE</div>\n<p style=\"margin:8px 0 0;font-style:italic;\">All property information, including addresses, pricing, photographs, seller details, and supporting documentation, is provided exclusively for the purpose of evaluating a potential transaction with Mestate / Hiredwise LLC.</p>\n<p style=\"margin:8px 0 0;font-style:italic;\">Buyers, agents, wholesalers, and other recipients may not directly or indirectly contact property owners, sellers, occupants, or their representatives, or attempt to negotiate or enter into a separate transaction involving any disclosed property without prior written authorization from Mestate / Hiredwise LLC.</p>\n<p style=\"margin:8px 0 0;font-style:italic;\">Unless otherwise disclosed in writing, properties presented are subject to existing contractual interests held by Mestate / Hiredwise LLC or its affiliated entities. Any purchase or acquisition by an approved buyer will be structured through an assignment of contractual rights, transfer of an applicable ownership interest, newly established entity, or another legally permissible transaction structure.</p>\n<div style=\"font-size:10px;letter-spacing:3px;font-weight:bold;color:#22345f;margin-top:20px;\">DISCLAIMER</div>\n<p style=\"margin:8px 0 0;font-style:italic;\">All property information is provided for informational purposes only and is believed to be accurate but is not guaranteed. Buyers must conduct their own independent due diligence, including verification of property details, comparable sales, estimated after-repair values (ARV), repair costs, title status, and any other relevant information.</p>\n<p style=\"margin:8px 0 0;font-style:italic;\">Mestate / Hiredwise LLC makes no guarantees or warranties regarding property condition, projected values, renovation estimates, or potential investment returns. All transactions are subject to applicable agreements, title review, and closing requirements.</p>\n<p style=\"margin:8px 0 0;font-style:italic;\">By reviewing or proceeding with a property opportunity, the recipient acknowledges and agrees to these terms.</p>\n<div style=\"margin-top:20px;border-top:1px solid #dcdfe4;padding-top:14px;color:#8b93a0;\">&copy; 2021 Mestate / Hiredwise LLC. All Rights Reserved.<br>Mestate, 2300 Wilson Blvd, Arlington, VA 22201</div>\n</td></tr>";
  var F = 'font-family:Arial,Helvetica,sans-serif;', G = "font-family:Georgia,'Times New Roman',serif;";

  // Phone rules (buyer page + email apps that read <style>). Inline styles stay the desktop look.
  var CSS = '<style>@media only screen and (max-width:480px){'
    +'.dt-wrap{word-break:break-word}.dt-outer{padding:12px 4px!important}'
    +'.dt-pad{padding-left:14px!important;padding-right:14px!important}'
    +'.dt-city{font-size:28px!important}'
    +'.dt-card{padding:12px 2px!important}.dt-lbl{font-size:9px!important;letter-spacing:0!important}.dt-val{font-size:16px!important;white-space:nowrap;word-break:normal}'
    +'.dt-fact{padding:3px 2px!important}.dt-fnum{font-size:16px!important;word-break:normal}.dt-flbl{font-size:8px!important;letter-spacing:0!important;word-break:normal}'
    +'.dt-split,.dt-split>tbody,.dt-split>tbody>tr,.dt-split>tbody>tr>td{display:block!important;width:100%!important;padding-left:0!important;text-align:left!important}'
    +'.dt-split img{width:100%!important;margin-top:12px}'
    +'.dt-comp{padding-left:3px!important;padding-right:3px!important}.dt-comp>div{padding:10px 8px!important}.dt-price{font-size:19px!important}'
    +'.dt-btn{font-size:15px!important;letter-spacing:0!important}'
    +'}</style>';
  function esc(v){ return String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
  function url(u){ u=String(u||'').trim(); return /^https?:\/\//i.test(u) ? esc(u) : ''; }
  function num(v){ var s=String(v||'').replace(/[$,\s]/g,''), m=s.match(/^(\d+(?:\.\d+)?)([km])?$/i); if(!m) return 0; return Math.round(+m[1]*(!m[2]?1:/k/i.test(m[2])?1000:1000000)); }
  function money(v){ var n=num(v); if(n) return '$'+n.toLocaleString('en-US'); return String(v||'').trim(); }
  function spread(p){ var a=num(p.price), b=num(p.arv); if(!a||!b||b<=a) return ''; var d=b-a; return d>=1000 ? '$'+Math.round(d/1000)+'K' : '$'+d; }
  // Rich text from the deal form: keep simple formatting tags only, no attributes.
  function tidy(h){ var blank='(?:\\s|&nbsp;|<br\\s*/?>|<(p|div)[^>]*>(?:\\s|&nbsp;|<br\\s*/?>)*</\\1>)+';
    return String(h||'').replace(/\r/g,'').replace(/>\s*\n\s*</g,'><').replace(/(<(p|div)[^>]*>(\s|&nbsp;|<br\s*\/?>)*<\/\2>\s*)+/gi,'<br>').replace(/(<br\s*\/?>(\s|&nbsp;)*){2,}/gi,'<br><br>').replace(/\n([ \t\u00a0]|&nbsp;)*(\n([ \t\u00a0]|&nbsp;)*)+/g,'\n\n').replace(new RegExp('^'+blank,'i'),'').replace(new RegExp('(?:\\s|&nbsp;|<br\\s*/?>)+$','i'),''); }
  function rich(h){ h=tidy(h); return esc(h).replace(/&lt;(\/?)(b|strong|i|em|u|ul|ol|li|p|br|div)(?:\s.*?)?\s*\/?&gt;/gi,'<$1$2>').replace(/&amp;(nbsp|amp|lt|gt|quot|#39);/g,'&$1;'); }
  // Email apps add their own margins to lists and paragraphs: pin them.
  function prose(h){ return rich(h).replace(/<(ul|ol)>/gi,'<$1 style="margin:0;padding-left:20px;">').replace(/<li>/gi,'<li style="margin:0 0 6px;">').replace(/<p>/gi,'<p style="margin:0 0 6px;">'); }
  function hasText(h){ return !!String(h||'').replace(/<[^>]*>|&nbsp;/g,'').trim(); }

  // City + state only, never the street: used when "Address as buyers see it" is blank.
  var STREET=/\S\s+(st|street|dr|drive|rd|road|ave|avenue|ln|lane|ct|court|blvd|way|pl|place|cir|circle|ter|terrace|hwy|pike|pkwy|trl|trail)\.?(\s+(n|s|e|w|ne|nw|se|sw))?$/i;
  function cityOf(a){
    var parts=String(a||'').split(',').map(function(s){return s.trim().replace(/\s*\d{5}(-\d{4})?$/,'').trim();}).filter(Boolean);
    if(parts.length<2) return '';
    return parts.filter(function(x){return !/[\d#]/.test(x) && !STREET.test(x);}).slice(-2).join(', ');
  }
  // The buyer box wins. Blank = the Address box, with the last two digits of the house number hidden (2404 -> 24xx).
  function shownAddress(p){
    var typed=String((p.email||{}).publicAddress||'').trim(); if(typed) return typed;
    var a=String(p.address||'').trim(); if(!/^\d/.test(a)) return '';
    return a.replace(/^(\d+)[A-Za-z]?(?![0-9A-Za-z])(\s*-\s*\d+[A-Za-z]?(?![0-9A-Za-z]))?/, function(all,n){ return n.slice(0,-2)+'xx'; });
  }
  function fields(p){
    var e=p.email||{}, addr=shownAddress(p), parts=addr.split(',').map(function(s){return s.trim();}).filter(Boolean);
    var city=String(e.cityState||'').trim() || cityOf(addr||p.address) || (parts[0]||'');
    var comps=(e.comps||[]).filter(function(c){ return c && (c.addr||c.price); });
    var hl=String(e.highlights||'').split('\n').map(function(s){return s.trim();}).filter(Boolean);
    return { addr:addr, name:addr||city||'this property', city:city.toUpperCase(),
      headline:String(e.headline||'').trim(), rehab:String(e.rehab||'').trim(), comps:comps, compNote:String(e.compNote||'').trim(),
      highlights:hl, price:money(p.price), arv:money(p.arv), spread:spread(p) };
  }
  function subject(p){ var f=fields(p), e=p.email||{}; return String(e.subject||'').trim() || ((f.rehab?f.rehab+' Rehab ':'Off-Market Deal ')+f.city.replace(/\w\S*/g,function(w){ return w.length===3&&w.slice(-1)===','?w:w.charAt(0)+w.slice(1).toLowerCase(); }).replace(/\b(Md|Va|Dc)\b/g,function(s){return s.toUpperCase();})); }

  function heading(t){ return '<table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="6" bgcolor="#d9693a" style="background:#d9693a;">&nbsp;</td><td style="padding-left:12px;font-size:14px;letter-spacing:3px;color:#22345f;font-weight:bold;">'+t+'</td></tr></table>'; }
  function row(inner, style){ return '<tr><td class="dt-pad" style="padding:28px 32px 0;'+F+(style||'')+'">'+inner+'</td></tr>'; }

  function top(p,f){
    var h='<tr><td height="8" bgcolor="#d9693a" style="height:8px;line-height:8px;font-size:0;background:#d9693a;">&nbsp;</td></tr>'
      +'<tr><td align="center" bgcolor="#ffffff" style="background:#ffffff;padding:26px 20px 18px;"><img src="'+LOGO+'" alt="Mestate - Let\'s Build Together" width="240" style="display:block;width:240px;max-width:70%;height:auto;border:0;"></td></tr>'
      +'<tr><td align="center" bgcolor="#22345f" style="background:#22345f;padding:34px 28px 0;'+F+'">'
      +'<div style="display:inline-block;background:#d9693a;color:#ffffff;font-size:11px;letter-spacing:3px;font-weight:bold;padding:8px 18px;border-radius:3px;">OFF-MARKET DEAL</div>'
      +(f.city?'<div class="dt-city" style="color:#ffffff;'+G+'font-size:36px;line-height:1.15;margin-top:18px;">'+esc(f.city)+'</div>':'')
      +(f.headline?'<div style="color:#c8d2e2;font-size:14px;letter-spacing:2px;text-transform:uppercase;margin-top:10px;">'+esc(f.headline)+'</div>':'')
      +(f.addr?'<div style="color:#ffffff;font-size:16px;margin-top:12px;font-weight:bold;"><span style="color:#ffffff;text-decoration:none;">'+esc(f.addr)+'</span></div>':'');
    var cards=[]; if(f.price) cards.push(['ASKING',f.price,'#22345f']); if(f.arv) cards.push(['PROJECTED ARV',f.arv,'#3f6c9b']); if(f.spread) cards.push(['GROSS SPREAD',f.spread,'#d9693a']);
    if(cards.length) h+='<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:26px;"><tr>'+cards.map(function(c,i){
      return '<td width="'+Math.floor(100/cards.length)+'%" align="center" class="dt-card" bgcolor="#ffffff" style="background:#ffffff;'+(i?'border-left:1px solid #dde2ea;':'')+'padding:18px 4px;"><div class="dt-lbl" style="font-size:10px;letter-spacing:2px;color:#6b7482;font-weight:bold;">'+c[0]+'</div><div class="dt-val" style="'+G+'font-size:25px;color:'+c[2]+';font-weight:bold;margin-top:5px;">'+esc(c[1])+'</div></td>'; }).join('')+'</tr></table>';
    else h+='<div style="height:30px;">&nbsp;</div>';
    h+='</td></tr>';
    var facts=[[p.beds,'BEDS'],[p.baths,'BATHS'],[p.sqft,'SQ FT'],[f.rehab,'REHAB'],[p.basement,'BASEMENT']].filter(function(x){return String(x[0]||'').trim();});
    var photo=url(p.headerPhoto);
    // One layout, never a blank area: the fact boxes and the photo are the same height (232px). No facts = full-width photo.
    var H=176, cols=facts.length<3?1:2, n=Math.ceil(facts.length/cols), tall=photo?Math.floor((H-8*(n-1))/n):72;
    var box=function(x,span){ return '<td'+(span?' colspan="3"':'')+' class="dt-fact" height="'+tall+'" align="center" valign="middle" bgcolor="#ffffff" style="height:'+tall+'px;background:#ffffff;border:1px solid #dde2ea;border-bottom:3px solid #3f6c9b;border-radius:8px;"><div class="dt-fnum" style="'+G+'font-size:'+(photo&&cols===1?34:22)+'px;color:#22345f;font-weight:bold;">'+esc(x[0])+'</div><div class="dt-flbl" style="font-size:10px;letter-spacing:2px;color:#d9693a;font-weight:bold;margin-top:3px;">'+x[1]+'</div></td>'; };
    var shot=function(w,extra){ return '<td '+extra+' valign="top" background="'+photo+'" bgcolor="#f4f6f9" style="background-color:#f4f6f9;background-image:url(\''+photo+'\');background-position:center center;background-size:cover;background-repeat:no-repeat;border-bottom:4px solid #d9693a;border-radius:6px;"><!--[if mso]><img src="'+photo+'" width="'+w+'" alt="" style="display:block;width:'+w+'px;border:0;"><![endif]--><div role="img" aria-label="Front of '+esc(f.name)+'" style="font-size:0;line-height:0;">&nbsp;</div></td>'; };
    var grid=function(per){ var out=[], gapW='<td width="8" style="width:8px;font-size:0;">&nbsp;</td>';
      for(var i=0;i<facts.length;i+=per){ var group=facts.slice(i,i+per);
        out.push('<tr>'+group.map(function(x){ return box(x, per===2 && group.length===1); }).join(gapW)+'</tr>'); }
      return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;'+(per>2?'table-layout:fixed;':'')+'">'+out.join('<tr><td height="8" style="height:8px;line-height:8px;font-size:0;">&nbsp;</td></tr>')+'</table>'; };
    var band=function(inner){ return '<tr><td class="dt-pad" bgcolor="#f4f6f9" style="background:#f4f6f9;padding:20px 28px;'+F+'">'+inner+'</td></tr>'; };
    if(photo && facts.length) h+=band('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;"><tr><td valign="top">'+grid(cols)+'</td><td width="8" style="width:8px;font-size:0;">&nbsp;</td>'+shot(200,'width="36%"')+'</tr></table>');
    else if(facts.length) h+=band(grid(facts.length));
    else if(photo) h+=band('<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>'+shot(544,'height="220"')+'</tr></table>');
    if(f.highlights.length) h+=row(heading('DEAL HIGHLIGHTS')+'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;font-size:15px;line-height:1.45;color:#2d3748;">'+f.highlights.map(function(t){
      return '<tr><td width="34" valign="top" style="padding:8px 0;"><div style="width:24px;height:24px;line-height:24px;border-radius:12px;background:#d9693a;color:#fff;text-align:center;font-size:13px;font-weight:bold;">&#10003;</div></td><td style="padding:8px 0;">'+esc(t)+'</td></tr>'; }).join('')+'</table>');
    return h;
  }
  function bigButton(href,label){ return '<tr><td align="center" style="padding:20px 32px 0;'+F+'"><a class="dt-btn" href="'+href+'" target="_blank" style="display:block;background:#22345f;border-bottom:4px solid #141f3a;border-radius:4px;color:#ffffff;font-size:18px;font-weight:900;text-decoration:none;padding:18px 10px;letter-spacing:1.5px;text-align:center;"><b>'+label+' &rarr;</b></a></td></tr>'; }
  function compsBlock(f){
    if(!f.comps.length) return '';
    var rows='';
    for(var i=0;i<f.comps.length;i+=2){
      rows+='<tr>'+[0,1].map(function(j){ var c=f.comps[i+j]; if(!c) return '';
        return '<td '+(f.comps[i+(j?0:1)]?'width="50%"':'colspan="2"')+' class="dt-comp" valign="top" style="padding:0 6px 12px;"><div style="background:#f4f6f9;border-top:4px solid #3f6c9b;border-radius:8px;padding:14px 16px;"><div style="font-size:10px;letter-spacing:2px;color:#d9693a;font-weight:bold;">SOLD</div><div class="dt-price" style="'+G+'font-size:25px;color:#22345f;font-weight:bold;margin-top:2px;">'+esc(money(c.price))+'</div><div style="font-size:13px;color:#5a6475;margin-top:3px;">'+esc(c.addr)+'</div><div style="margin-top:10px;"><span style="display:inline-block;background:#d9693a;color:#ffffff;font-size:13px;font-weight:bold;letter-spacing:2px;padding:6px 12px;border-radius:3px;">SOLD AS-IS</span></div></div></td>'; }).join('')+'</tr>';
    }
    return row(heading('COMPARABLE SALES')+'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;">'+rows+'</table>'+(f.compNote?'<div style="font-size:13px;color:#6b7482;margin-top:4px;font-style:italic;line-height:1.5;">'+esc(f.compNote)+'</div>':''));
  }
  function shell(title, body, pre){
    return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+'</title>'+CSS+'</head><body style="margin:0;padding:0;background:#eef0f4;">'
      +(pre?'<div style="display:none;max-height:0;overflow:hidden;opacity:0;">'+esc(pre)+'</div>':'')+inner(body)+'</body></html>';
  }
  function inner(body){ return '<table class="dt-wrap" role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#eef0f4"><tr><td class="dt-outer" align="center" style="padding:26px 12px;"><table role="presentation" width="600" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="max-width:600px;width:100%;background:#ffffff;border-radius:6px;overflow:hidden;">'+body+'</table></td></tr></table>'; }

  function preheader(p){ var f=fields(p); var bits=[f.price&&'asking '+f.price, f.arv&&'ARV '+f.arv, f.spread&&f.spread+' potential spread'].filter(Boolean).join(', '); return 'Off-market: '+[bits,f.name].filter(Boolean).join('. ')+'.'; }

  function gap(f,p,more){ return (more||f.highlights.length) ? '<tr><td height="28">&nbsp;</td></tr>' : ''; }
  var TEXT='font-size:15px;line-height:1.5;color:#2d3748;';
  function about(p){ return hasText(p.description) ? row(heading('PROPERTY DETAILS')+'<div style="margin-top:12px;white-space:pre-line;">'+prose(p.description)+'</div>',TEXT) : ''; }
  function compDetails(p,f){
    var b=compsBlock(f);
    if(!f.comps.length && f.compNote) b+=row('<div style="font-size:13px;color:#6b7482;font-style:italic;line-height:1.5;">'+esc(f.compNote)+'</div>');
    if(hasText(p.comps)) b+=row((f.comps.length?'':heading('COMPARABLE SALES'))+'<div style="margin-top:12px;white-space:pre-line;">'+prose(p.comps)+'</div>',TEXT);
    var shots=(p.compsPhotos||[]).map(url).filter(Boolean);
    if(shots.length) b+=row((f.comps.length||hasText(p.comps)?'':heading('COMPARABLE SALES')+'<div style="height:12px;line-height:12px;font-size:0;">&nbsp;</div>')+shots.map(function(u){ return '<a href="'+u+'" target="_blank"><img src="'+u+'" alt="Comp, tap to open full size" width="536" style="display:block;width:100%;max-width:536px;height:auto;border:0;border-radius:6px;margin-bottom:8px;"></a>'; }).join(''));
    if(hasText(p.notes)) b+=row(heading('DEAL NOTES')+'<div style="margin-top:12px;white-space:pre-line;">'+prose(p.notes)+'</div>',TEXT);
    return b;
  }
  // Every uploaded photo, shown in the email itself (no tap needed to see them).
  function gallery(p){
    var list=(p.photos||[]).map(url).filter(function(u){ return u && u!==url(p.headerPhoto); });
    if(!list.length) return '';
    var rows='';
    for(var i=0;i<list.length;i+=2){
      rows+='<tr>'+[list[i],list[i+1]].filter(Boolean).map(function(u){
        return '<td '+(list[i+1]?'width="50%"':'colspan="2"')+' valign="top" style="padding:0 4px 8px;"><a href="'+u+'" target="_blank"><img src="'+u+'" alt="Property photo" width="'+(list[i+1]?260:528)+'" style="display:block;width:100%;height:auto;border:0;border-radius:6px;"></a></td>'; }).join('')+'</tr>';
    }
    return row(heading('PHOTOS')+'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;">'+rows+'</table>');
  }
  function email(p, link){
    var f=fields(p), pics=url(p.photosLink)||url(link), offer=url(link)?url(link)+'#offer':'mailto:'+MAIL+'?subject='+encodeURIComponent('Offer on '+f.name);
    var head=top(p,f), b=head+about(p)+gallery(p)+(pics?bigButton(pics,'CLICK HERE FOR MORE PICTURES'):'')+compDetails(p,f);
    b+=gap(f,p,b!==head)+'<tr><td align="center" bgcolor="#22345f" style="background:#22345f;padding:36px 24px 32px;'+F+'">'
      +'<div style="color:#ffffff;'+G+'font-size:24px;">Interested in this deal?</div>'
      +'<div style="color:#c8d2e2;font-size:14px;margin:8px 0 22px;">'+(f.price?'Asking '+esc(f.price)+'. ':'')+'Serious buyers only.</div>'
      // Email apps block typing, so this is the form drawn in place: every box opens the real one on the buyer page.
      +'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:360px;margin:0 auto;background:#ffffff;border-radius:12px;border-top:5px solid #d9693a;"><tr><td style="padding:20px 18px;text-align:left;">'
      +'<div style="color:#22345f;font-weight:bold;font-size:17px;text-align:center;margin-bottom:14px;">Submit an offer</div>'
      +['Your name','Your offer ($)','Phone','Email','Note (optional)'].map(function(t){ return '<a href="'+offer+'" target="_blank" style="display:block;margin-bottom:10px;padding:14px;font-size:16px;border-radius:8px;border:1px solid #d5dbe6;background:#f4f6f9;color:#6b7482;text-decoration:none;">'+t+'</a>'; }).join('')
      +'<a href="'+offer+'" target="_blank" style="display:block;background:#d9693a;color:#ffffff;font-size:17px;font-weight:bold;text-align:center;text-decoration:none;padding:15px;border-radius:8px;">Submit Offer &rarr;</a>'
      +'<div style="color:#6b7482;font-size:12px;text-align:center;margin-top:10px;">Tap any box to fill in your offer.</div></td></tr></table>'
      +'<div style="color:#c8d2e2;font-size:14px;margin-top:18px;">Call or text <a href="tel:'+TEL+'" style="color:#ffffff;">'+PHONE+'</a></div><div style="color:#a7b4ca;font-size:12px;margin-top:10px;">Photos and property access available on request.</div></td></tr>'
      +FOOTER;
    return shell(f.name, b, String((p.email||{}).preview||'').trim() || preheader(p));
  }

  function pageBody(p){
    var f=fields(p), b=top(p,f), head=b;
    var photos=(p.photos||[]).map(url).filter(Boolean), folder=url(p.photosLink);
    b+=about(p);
    if(photos.length) b+=row(heading('PHOTOS')+'<div style="margin-top:14px;display:flex;flex-wrap:wrap;gap:8px;">'+photos.map(function(u){ return '<a href="'+u+'" target="_blank" style="flex:1 1 160px;"><img src="'+u+'" alt="" loading="lazy" style="width:100%;height:130px;object-fit:cover;border-radius:6px;display:block;"></a>'; }).join('')+'</div>');
    if(folder) b+=bigButton(folder,'CLICK HERE FOR MORE PICTURES');
    b+=compDetails(p,f);
    var btn='display:inline-block;margin:4px;padding:14px 22px;border-radius:6px;font-weight:bold;text-decoration:none;color:#ffffff;';
    var input='width:100%;box-sizing:border-box;margin-bottom:10px;padding:14px;font-size:16px;border-radius:8px;border:1px solid #d5dbe6;background:#f4f6f9;color:#1f2937;';
    b+=gap(f,p,b!==head)+'<tr><td id="offer" align="center" bgcolor="#22345f" style="background:#22345f;padding:36px 24px 32px;'+F+'">'
      +'<div style="color:#ffffff;'+G+'font-size:24px;">Interested in this deal?</div>'
      +'<div style="color:#c8d2e2;font-size:14px;line-height:1.5;margin:8px 0 18px;">Showings are by appointment only. Call or text Micky at '+PHONE+'. Serious cash buyers only.</div>'
      +'<a href="tel:'+TEL+'" style="'+btn+'background:#d9693a;">&#128222; Call</a><a href="sms:'+TEL+'" style="'+btn+'background:#3f6c9b;">&#128172; Text Micky</a><a href="mailto:'+MAIL+'?subject='+encodeURIComponent('Question about '+f.name)+'" style="'+btn+'background:#3f6c9b;">&#9993;&#65039; Email</a>'
      +'<form class="dt-offer" style="max-width:360px;margin:22px auto 0;background:#ffffff;border-radius:12px;border-top:5px solid #d9693a;padding:20px 18px;text-align:left;">'
      +'<div style="color:#22345f;font-weight:bold;font-size:17px;text-align:center;margin-bottom:14px;">Submit an offer</div>'
      +'<input name="name" required maxlength="80" placeholder="Your name" style="'+input+'">'
      +'<input name="amount" required maxlength="20" inputmode="decimal" placeholder="Your offer ($)" style="'+input+'">'
      +'<input name="phone" maxlength="30" type="tel" placeholder="Phone" style="'+input+'">'
      +'<input name="email" maxlength="120" type="email" placeholder="Email" style="'+input+'">'
      +'<input name="message" maxlength="600" placeholder="Note (optional)" style="'+input+'">'
      +'<input name="website" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px;" aria-hidden="true">'
      +'<button type="submit" style="width:100%;padding:15px;font-size:17px;font-weight:bold;border:0;border-radius:8px;background:#d9693a;color:#ffffff;cursor:pointer;">Submit Offer</button>'
      +'<div class="dt-msg" role="status" style="color:#22345f;font-size:14px;margin-top:12px;text-align:center;line-height:1.5;"></div></form></td></tr>'
      +FOOTER;
    return b;
  }
  function page(p){ return shell(fields(p).name, pageBody(p)); }

  function wire(el, token){
    var form=el.querySelector('form.dt-offer'); if(!form) return;
    form.addEventListener('submit', function(ev){
      ev.preventDefault();
      var v=function(n){ return form.elements[n].value.trim(); }, msg=form.querySelector('.dt-msg'), btn=form.querySelector('button');
      if(!v('phone') && !v('email')){ msg.textContent='Please add a phone number or an email.'; return; }
      btn.disabled=true; msg.textContent='Sending...';
      fetch(API+'deal-offer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:token,name:v('name'),amount:v('amount'),phone:v('phone'),email:v('email'),message:v('message'),website:v('website')})})
        .then(function(r){ return r.json(); })
        .then(function(j){ if(!j.ok) throw new Error(j.detail||'Could not send.'); form.reset(); msg.textContent='✅ Got it! We received your offer and will contact you.'; btn.textContent='Offer sent'; })
        .catch(function(e){ btn.disabled=false; msg.textContent=(e.message||'Could not send.')+' You can also text '+PHONE+'.'; });
    });
  }
  function fromRow(q){ return {address:q.address,headerPhoto:q.header_photo,price:q.price,arv:q.arv,beds:q.beds,baths:q.baths,sqft:q.sqft,description:q.description,basement:q.basement,comps:q.comps,compsPhotos:q.comps_photos||[],notes:q.notes,photos:q.photos||[],photosLink:q.photos_link,email:q.email_fields||{}}; }
  function mount(el, token){
    var q=new URLSearchParams(location.search); token=token||q.get('token')||q.get('p')||q.get('deal')||q.keys().next().value||'';
    var say=function(t){ el.innerHTML='<div style="padding:60px 20px;text-align:center;'+F+'color:#22345f;">'+t+'</div>'; };
    say('Loading...');
    if(!token) return say('Deal not found. Ask us for a new link: '+PHONE);
    fetch(API+'get-property?token='+encodeURIComponent(token)).then(function(r){ return r.json(); }).then(function(j){
      if(!j.property) return say('This deal link is out of date. Text us: '+PHONE);
      var p=fromRow(j.property); document.title=fields(p).name;
      el.innerHTML=CSS+inner(pageBody(p)); wire(el, token);
      if(location.hash==='#offer'){ var o=el.querySelector('#offer'); if(o) o.scrollIntoView(); }
    }).catch(function(){ say('Could not load. Please try again.'); });
  }
  window.DealTemplate={ email:email, page:page, subject:subject, mount:mount, wire:wire, fields:fields, cityOf:cityOf };
})();
