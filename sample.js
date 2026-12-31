/* PDF de ejemplo, creado en el momento (datos ficticios). */
async function samplePdf() {
  const L = PDFLib, d = await L.PDFDocument.create(), R = await d.embedFont('Helvetica'), B = await d.embedFont('Helvetica-Bold'), ink = L.rgb(.09, .09, .17), blue = L.rgb(.13, .19, .61); d.setTitle('Ejemplo OKPDF');
  const text = (p, s, x, y, size = 11.5, font = R, color = ink) => p.drawText(s, { x, y, size, font, color });
  const para = (p, s, y) => { let l = ''; for (const w of s.split(' ')) { if (R.widthOfTextAtSize(l + w, 11.5) > 475) { text(p, l, 60, y); y -= 17; l = ''; } l += w + ' '; } text(p, l, 60, y); return y - 30; };
  let p = d.addPage([595, 842]); p.drawRectangle({ x: 0, y: 700, width: 595, height: 142, color: blue }); text(p, 'Propuesta de taller', 60, 762, 32, B, L.rgb(1, 1, 1)); text(p, 'Documento de ejemplo con datos ficticios', 60, 732, 13, R, L.rgb(1, 1, 1));
  let y = 655; text(p, 'Qué incluye', 60, y, 17, B); y = para(p, 'El taller dura dos jornadas de cuatro horas y está pensado para grupos de hasta doce personas. La primera jornada recorre los conceptos básicos con ejercicios cortos. La segunda se dedica a resolver un caso propuesto por el grupo.', y - 26);
  text(p, 'Condiciones', 60, y, 17, B); y = para(p, 'La fecha se confirma con diez días de anticipación. Si es necesario cambiarla, basta un aviso por escrito con cinco días hábiles. El material queda en poder de los participantes al terminar la segunda jornada.', y - 26);
  text(p, 'Para probar', 60, y, 17, B); y -= 28; for (const s of ['Resalta la frase sobre los diez días de anticipación.', 'Escribe una nota al margen con la herramienta Texto.', 'Busca la palabra jornada.', 'Llena el formulario de la página 2 y firma al final.', 'Entra en Páginas y cambia el orden.']) { p.drawCircle({ x: 65, y: y + 4, size: 2.5, color: blue }); text(p, s, 78, y); y -= 21; }
  p = d.addPage([595, 842]); text(p, 'Ficha de inscripción', 60, 765, 26, B); const f = d.getForm(), box = { borderWidth: 0, backgroundColor: L.rgb(.95, .95, .98) };
  const field = (n, l, yy, x = 60, w = 475, h = 26) => { text(p, l, x, yy + h + 6, 11, B); const t = f.createTextField(n); if (h > 30) t.enableMultiline(); t.addToPage(p, { x, y: yy, width: w, height: h, font: R, ...box }); t.setFontSize(12); };
  field('nombre', 'Nombre completo', 690); field('correo', 'Correo', 625, 60, 230); field('telefono', 'Teléfono', 625, 305, 230);
  text(p, 'Horario', 60, 587, 11, B); const h = f.createDropdown('horario'); h.addOptions(['Mañana', 'Tarde']); h.addToPage(p, { x: 60, y: 555, width: 230, height: 26, font: R, ...box }); h.setFontSize(12);
  text(p, 'Modalidad', 305, 587, 11, B); const r = f.createRadioGroup('modalidad'); r.addOptionToPage('Presencial', p, { x: 305, y: 560, width: 15, height: 15 }); text(p, 'Presencial', 326, 563); r.addOptionToPage('En línea', p, { x: 415, y: 560, width: 15, height: 15 }); text(p, 'En línea', 436, 563);
  field('comentarios', 'Comentarios', 430, 60, 475, 90); const c = f.createCheckBox('acepto'); c.addToPage(p, { x: 60, y: 392, width: 15, height: 15 }); text(p, 'Acepto las condiciones de la página 1', 84, 395);
  p.drawLine({ start: { x: 60, y: 250 }, end: { x: 290, y: 250 }, thickness: 1, color: ink }); text(p, 'Firma', 60, 233, 11);
  p = d.addPage([842, 595]); text(p, 'Calendario', 60, 520, 26, B); [['Semana 1', 'Confirmación de fecha y lista de asistentes'], ['Semana 2', 'Primera jornada: conceptos y ejercicios'], ['Semana 3', 'Segunda jornada: caso del grupo'], ['Semana 4', 'Entrega del material y cierre']].forEach(([a, b], i) => { const yy = 440 - i * 78; p.drawRectangle({ x: 60, y: yy, width: 722, height: 62, color: i % 2 ? L.rgb(.93, .94, .99) : L.rgb(.87, .89, .98) }); text(p, a, 78, yy + 25, 15, B, blue); text(p, b, 210, yy + 25, 14); });
  return d.save();
}
