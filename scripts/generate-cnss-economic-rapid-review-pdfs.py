from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.pagesizes import A4
from reportlab.lib.colors import HexColor
from arabic_reshaper import reshape
from bidi.algorithm import get_display

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "output" / "pdf"
OUT.mkdir(parents=True, exist_ok=True)
FONT = Path("C:/Windows/Fonts/arial.ttf")
BOLD = Path("C:/Windows/Fonts/arialbd.ttf")
pdfmetrics.registerFont(TTFont("Arial", str(FONT)))
pdfmetrics.registerFont(TTFont("Arial-Bold", str(BOLD)))

BLUE = HexColor("#1559A8")
NAVY = HexColor("#16324F")
LIGHT = HexColor("#EAF2FB")
GRAY = HexColor("#4B5563")
WHITE = HexColor("#FFFFFF")
W, H = A4

AR_SECTIONS = [
 ("1. الاقتصاد الكلي: الصورة العامة", [
  "الناتج الداخلي الإجمالي هو قيمة السلع والخدمات النهائية المنتجة داخل الاقتصاد خلال فترة. الناتج الاسمي يقاس بأسعار الفترة، والحقيقي يعزل أثر تغير الأسعار.",
  "النمو الحقيقي يعني زيادة مستدامة في الإنتاج الحقيقي. أما الدورة الاقتصادية فتمر عادة بالتوسع، الذروة، التباطؤ أو الركود، ثم التعافي.",
  "التضخم ارتفاع عام ومستمر في مستوى الأسعار، وليس ارتفاع سلعة واحدة. التضخم المتوقع يؤثر في الأجور الاسمية والعقود وأسعار الفائدة.",
  "البطالة قد تكون احتكاكية أو هيكلية أو دورية. البطالة الدورية ترتفع مع ضعف الطلب الكلي، بينما الهيكلية تنتج عن عدم توافق المهارات والوظائف.",
  "الطلب الكلي = الاستهلاك + الاستثمار + الإنفاق الحكومي + صافي الصادرات. صدمة الطلب تحرك الإنتاج والأسعار، وصدمة العرض قد ترفع الأسعار وتخفض الإنتاج معا."]),
 ("2. المدارس والنظريات والرواد", [
  "آدم سميث: تقسيم العمل ورفع الإنتاجية، والمصلحة الفردية قد تنسق النشاط عبر الأسعار والمنافسة ضمن مؤسسات وقواعد سليمة.",
  "ريكاردو: الميزة النسبية تفسر مكاسب التبادل حتى لو كان طرف أكثر كفاءة مطلقا في كل السلع.",
  "قانون ساي في صيغته المبسطة: الإنتاج يولد دخولا قادرة على تمويل الطلب؛ لكن الاكتناز والجمود قد يمنعان التوازن السريع.",
  "كينز: الطلب الفعال يحدد الإنتاج والتشغيل في الأجل القصير؛ يمكن أن يستقر الاقتصاد دون التشغيل الكامل، لذلك قد يلزم تدخل مالي مضاد للدورة.",
  "النقديون وفريدمان: التضخم المستمر يرتبط بنمو النقود أسرع من الإنتاج على المدى الطويل، مع أهمية التوقعات وقواعد السياسة.",
  "شومبيتر: الابتكار وريادة الأعمال يطلقان التدمير الخلاق؛ تقنيات ومؤسسات جديدة تحل محل القديمة.",
  "سولو: تراكم رأس المال والعمل والتقدم التقني يفسر النمو؛ تناقص عائد رأس المال يجعل التقنية محركا طويل الأجل.",
  "النمو الداخلي ورأس المال البشري: التعليم والمهارات والبحث والابتكار يمكن أن تولد عوائد معرفية وتدعم نموا مستمرا."]),
 ("3. نماذج كلية يجب تمييزها", [
  "معادلة كمية النقود: M × V = P × Y. إذا استقرت سرعة التداول والناتج، فإن زيادة النقود تنعكس أساسا في الأسعار؛ لكن هذه الفرضيات ليست ثابتة دائما.",
  "IS–LM: منحنى IS يمثل توازن سوق السلع، وLM توازن سوق النقود. توسع مالي يحرك IS، وتوسع نقدي يحرك LM، والنتيجة تتوقف على الميلين والظروف.",
  "فخ السيولة: عند فائدة شديدة الانخفاض قد يحتفظ الناس بالنقود، فتضعف فعالية زيادة السيولة وحدها ويزداد دور السياسة المالية والتوقعات.",
  "منحنى فيليبس: قد تظهر في الأجل القصير علاقة عكسية بين البطالة والتضخم، لكنها ليست مقايضة دائمة؛ التوقعات وصدمات العرض تحرك المنحنى.",
  "المضاعف الكينزي المبسط = 1 ÷ (1 − الميل الحدي للاستهلاك). الضرائب والادخار والواردات تسربات تقلل المضاعف الفعلي."]),
 ("4. الاقتصاد الجزئي", [
  "الطلب يتحرك عكسيا مع السعر مع ثبات العوامل الأخرى، والعرض غالبا طردي. تغير السعر يحركنا على المنحنى؛ تغير الدخل أو التكاليف أو التوقعات ينقل المنحنى.",
  "مرونة الطلب السعرية تقيس استجابة الكمية لتغير السعر. الطلب المرن يجعل رفع السعر مخفضا للإيراد الكلي غالبا، والعكس للطلب غير المرن.",
  "التكلفة الحدية هي تكلفة وحدة إضافية. المنشأة التنافسية تقارن السعر بالتكلفة الحدية، لكن قرار الاستمرار قصير الأجل يراعي التكاليف المتغيرة.",
  "المنافسة الكاملة: منشآت متلقية للسعر. الاحتكار: بائع ذو قوة سوقية. احتكار القلة: قرارات كل منشأة تعتمد على ردود المنافسين.",
  "الأثر الخارجي يجعل التكلفة أو المنفعة الاجتماعية تختلف عن الخاصة؛ من أدوات المعالجة الضريبة أو الدعم أو التنظيم أو تحديد الحقوق."]),
 ("5. السياسة النقدية والمالية", [
  "البنك المركزي يستخدم سعر الفائدة وعمليات السوق والاحتياطي وأدوات السيولة. التشديد النقدي يهدف عادة لكبح التضخم لكنه قد يبطئ النشاط.",
  "انتقال السياسة النقدية يمر عبر الفائدة والائتمان وسعر الصرف وأسعار الأصول والتوقعات؛ لذلك لا يظهر أثر القرار فوريا أو بالقوة نفسها دائما.",
  "السياسة المالية تغير الإنفاق والضرائب. التوسع المالي يدعم الطلب، لكن أثره يتأثر بالتمويل، والمضاعف، وطاقة الاقتصاد، والدين، ومزاحمة الاستثمار.",
  "المثبتات التلقائية مثل الضرائب التصاعدية وتحويلات البطالة تخفف الدورة دون قرار جديد. العجز تدفق سنوي، والدين رصيد متراكم."]),
 ("6. مبادئ الإحصاء والقراءة الكمية", [
  "المتوسط يتأثر بالقيم المتطرفة، والوسيط أكثر مقاومة لها. الانحراف المعياري يقيس التشتت حول المتوسط ولا يحدد سببه.",
  "العينة جزء من المجتمع. جودة التقدير تتطلب تمثيلا مناسبا؛ زيادة حجم عينة منحازة لا تزيل الانحياز.",
  "الارتباط لا يثبت السببية؛ قد توجد علاقة عكسية أو متغير ثالث. يجب فحص التصميم والزمن والآلية الاقتصادية.",
  "الرقم القياسي يقارن مستوى متغير بسنة أساس. تغيير سنة الأساس لا يغير التطور الاقتصادي الحقيقي، بل طريقة العرض."]),
 ("7. الصندوق الوطني للضمان الاجتماعي CNSS", [
  "المنطق التأميني يقوم على الاشتراكات وتجميع المخاطر وتمويل المنافع التي يقررها النظام. ميّز بين المؤمن أو المشترك، رب العمل، المستفيد، والمنفعة.",
  "الاستدامة تتأثر بعدد المشتركين النشطين والأجور والتحصيل وعدد المستفيدين وقيمة المنافع والعائد على الاحتياطيات.",
  "ضعف التحصيل أو اتساع العمل غير المنظم يقلل الإيرادات ويهدد التغطية. المعالجة تجمع بين تبسيط الإجراءات والرقابة والبيانات والتوعية.",
  "الاحتياطيات ليست إيرادا جاريا حرا؛ تدار بسياسة استثمار تراعي السلامة والسيولة والعائد والالتزامات المستقبلية.",
  "عند تحليل أي قرار للصندوق اسأل: من يدفع؟ من يستفيد؟ متى يحدث التدفق؟ ما الخطر؟ وما أثره في الاستدامة والعدالة؟"]),
 ("8. حساب سريع متوقع", [
  "نسبة التغير = (القيمة الجديدة − القديمة) ÷ القديمة × 100.",
  "الأجر الحقيقي تقريبا = نمو الأجر الاسمي − التضخم، عندما تكون النسب صغيرة.",
  "إذا كان الميل الحدي للاستهلاك 0.8 فالمضاعف المبسط 5، لكن الضرائب والواردات والقيود تقلله.",
  "لا تخلط بين النسبة المئوية والنقطة المئوية: الانتقال من 10% إلى 12% يساوي نقطتين مئويتين، أو زيادة نسبية 20%."]),
 ("9. فخاخ الخيارات في QCM", [
  "لا تختَر عبارة صحيحة عموما إن كانت لا تجيب عن الوقائع المحددة. افصل الأجل القصير عن الطويل، والاسمي عن الحقيقي، والتدفق عن الرصيد.",
  "العبارات القطعية مثل دائما، أبدا، وحده، بالضرورة غالبا تحتاج تدقيقا. قد تكون عدة إجابات صحيحة؛ قيّم كل خيار مستقلا.",
  "في السؤال التطبيقي: حدد الصدمة، السوق المتأثر، اتجاه الأثر، الأفق الزمني، ثم الاستثناءات أو شروط النتيجة."]),
]

FR_SECTIONS = [
 ("1. Macroéconomie : la vue d'ensemble", [
  "Le PIB mesure la valeur des biens et services finaux produits sur le territoire pendant une période. Le PIB nominal utilise les prix courants ; le PIB réel neutralise l'effet des prix.",
  "La croissance réelle est une hausse durable de la production réelle. Le cycle passe généralement par expansion, pic, ralentissement ou récession, puis reprise.",
  "L'inflation est une hausse générale et persistante des prix, non la hausse isolée d'un produit. Les anticipations influencent salaires, contrats et taux d'intérêt.",
  "Le chômage peut être frictionnel, structurel ou conjoncturel. Le conjoncturel augmente avec la faiblesse de la demande ; le structurel vient d'une inadéquation durable des compétences.",
  "Demande globale = consommation + investissement + dépenses publiques + exportations nettes. Un choc d'offre négatif peut simultanément relever les prix et réduire la production."]),
 ("2. Écoles, théories et auteurs", [
  "Adam Smith : division du travail, productivité et coordination par les prix et la concurrence, dans un cadre institutionnel approprié.",
  "Ricardo : l'avantage comparatif explique les gains de l'échange même si un pays possède un avantage absolu dans toutes les productions.",
  "Loi de Say, version simplifiée : la production distribue des revenus capables de financer la demande ; thésaurisation et rigidités peuvent toutefois empêcher l'ajustement rapide.",
  "Keynes : la demande effective détermine production et emploi à court terme ; un équilibre de sous-emploi est possible et peut justifier une politique budgétaire contracyclique.",
  "Monétarisme et Friedman : à long terme, une inflation persistante est liée à une monnaie croissant plus vite que la production, avec un rôle central des anticipations.",
  "Schumpeter : innovation, entrepreneur et destruction créatrice renouvellent les techniques et les entreprises.",
  "Solow : capital, travail et progrès technique expliquent la croissance ; les rendements décroissants donnent à la technologie un rôle de long terme.",
  "Croissance endogène et capital humain : éducation, compétences, recherche et diffusion des connaissances peuvent soutenir durablement la productivité."]),
 ("3. Modèles macroéconomiques à distinguer", [
  "Équation quantitative : M × V = P × Y. Si vitesse et production sont stables, la monnaie agit surtout sur les prix ; ces hypothèses doivent toujours être vérifiées.",
  "IS–LM : IS représente l'équilibre du marché des biens et LM celui de la monnaie. Une relance budgétaire déplace IS ; une expansion monétaire déplace LM.",
  "Trappe à liquidité : à un taux très bas, la demande de monnaie peut absorber la liquidité supplémentaire et réduire l'efficacité de la seule politique monétaire.",
  "Courbe de Phillips : un arbitrage inflation-chômage peut apparaître à court terme, mais il n'est pas permanent ; anticipations et chocs d'offre déplacent la courbe.",
  "Multiplicateur keynésien simple = 1 ÷ (1 − propension marginale à consommer). Impôts, épargne et importations sont des fuites qui réduisent le multiplicateur effectif."]),
 ("4. Microéconomie", [
  "Une variation du prix provoque un mouvement sur la courbe ; revenu, coûts, technologie ou anticipations déplacent la courbe de demande ou d'offre.",
  "L'élasticité-prix mesure la réaction de la quantité au prix. Avec une demande élastique, une hausse de prix réduit généralement la recette totale.",
  "Le coût marginal est le coût d'une unité supplémentaire. En concurrence, l'entreprise compare prix et coût marginal, tout en considérant les coûts variables à court terme.",
  "Concurrence parfaite : preneur de prix. Monopole : pouvoir de marché. Oligopole : chaque décision dépend des réactions des concurrents.",
  "Une externalité crée un écart entre coût ou bénéfice privé et social ; taxe, subvention, réglementation ou droits de propriété peuvent la corriger."]),
 ("5. Politiques monétaire et budgétaire", [
  "La banque centrale agit par taux directeurs, opérations de marché, réserves et liquidité. Le resserrement freine l'inflation mais peut ralentir l'activité.",
  "La transmission passe par taux, crédit, change, prix d'actifs et anticipations : les délais et l'intensité varient selon la conjoncture.",
  "La politique budgétaire agit par dépenses et impôts. Son effet dépend du financement, du multiplicateur, des capacités disponibles, de la dette et de l'éviction.",
  "Les stabilisateurs automatiques amortissent le cycle sans nouvelle décision. Le déficit est un flux annuel ; la dette est un stock accumulé."]),
 ("6. Statistique et lecture des données", [
  "La moyenne est sensible aux valeurs extrêmes ; la médiane y résiste mieux. L'écart-type mesure la dispersion, pas sa cause.",
  "Un échantillon doit représenter la population. Agrandir un échantillon biaisé ne supprime pas le biais de sélection.",
  "Corrélation ne signifie pas causalité : causalité inverse et variable omise doivent être examinées.",
  "Un indice compare une variable à une période de base. Changer la base modifie la présentation, non l'évolution économique réelle."]),
 ("7. CNSS : logique économique essentielle", [
  "Le système combine cotisations, mutualisation des risques et prestations prévues par les textes. Distinguer assuré, employeur, bénéficiaire, cotisation et prestation.",
  "La soutenabilité dépend des cotisants, salaires, recouvrement, bénéficiaires, niveau des prestations et rendement des réserves.",
  "Faible recouvrement et informalité réduisent les ressources ; la réponse associe simplification, contrôle, qualité des données et sensibilisation.",
  "Les réserves ne sont pas une recette libre : leur placement doit équilibrer sécurité, liquidité, rendement et engagements futurs.",
  "Pour toute décision : qui paie, qui reçoit, à quelle date, quel risque est couvert, et quel effet sur équité et soutenabilité ?"]),
 ("8. Calculs simples", [
  "Taux de variation = (nouvelle valeur − ancienne valeur) ÷ ancienne valeur × 100.",
  "Croissance du salaire réel ≈ croissance du salaire nominal − inflation, pour de faibles taux.",
  "Avec une propension marginale à consommer de 0,8, le multiplicateur simple vaut 5 ; fuites et contraintes le réduisent.",
  "Passer de 10 % à 12 % représente 2 points de pourcentage, mais une hausse relative de 20 %."]),
 ("9. Pièges fréquents du QCM", [
  "Une proposition vraie en général peut être fausse dans le cas présenté. Distinguer court/long terme, nominal/réel, flux/stock et privé/social.",
  "Les mots toujours, jamais, uniquement ou nécessairement signalent souvent une condition trop forte. Plusieurs réponses peuvent être justes : évaluer chaque option séparément.",
  "Dans un cas : identifier le choc, le marché, le sens de l'effet, l'horizon, puis les hypothèses et exceptions."]),
]

def rtl(s):
    return get_display(reshape(s))

def wrap(text, font, size, width, is_ar):
    words = text.split()
    lines, current = [], []
    for word in words:
        candidate = " ".join(current + [word])
        display = rtl(candidate) if is_ar else candidate
        if current and pdfmetrics.stringWidth(display, font, size) > width:
            lines.append(" ".join(current)); current = [word]
        else:
            current.append(word)
    if current: lines.append(" ".join(current))
    return lines

def build(path, title, subtitle, sections, is_ar):
    c = canvas.Canvas(str(path), pagesize=A4)
    page = 0
    y = 0
    margin = 42
    usable = W - 2 * margin

    def header():
        nonlocal page, y
        page += 1
        c.setFillColor(BLUE); c.rect(0, H - 54, W, 54, fill=1, stroke=0)
        c.setFillColor(WHITE); c.setFont("Arial-Bold", 12)
        label = title if page == 1 else ("مراجعة سريعة — إطار اقتصادي CNSS" if is_ar else "Révision express — Cadre économiste CNSS")
        c.drawRightString(W - margin, H - 34, rtl(label) if is_ar else label) if is_ar else c.drawString(margin, H - 34, label)
        c.setFillColor(GRAY); c.setFont("Arial", 8); c.drawCentredString(W / 2, 20, str(page))
        y = H - 76

    def ensure(height):
        nonlocal y
        if y - height < 40:
            c.showPage(); header()

    header()
    c.setFillColor(NAVY); c.setFont("Arial-Bold", 22 if is_ar else 17)
    c.drawRightString(W - margin, y, rtl(title)) if is_ar else c.drawString(margin, y, title)
    y -= 30
    c.setFillColor(GRAY); c.setFont("Arial", 11)
    for line in wrap(subtitle, "Arial", 11, usable, is_ar):
        c.drawRightString(W - margin, y, rtl(line)) if is_ar else c.drawString(margin, y, line)
        y -= 17
    y -= 8
    c.setFillColor(LIGHT); c.roundRect(margin, y - 54, usable, 54, 8, fill=1, stroke=0)
    c.setFillColor(NAVY); c.setFont("Arial-Bold", 10)
    note = "اقرأ التعريف ثم العلاقة والشرط والاستثناء. ركز على الفهم والتمييز، لا الحفظ المعزول." if is_ar else "Lire la définition, puis la relation, la condition et l'exception. Priorité à la compréhension et aux distinctions."
    for i, line in enumerate(wrap(note, "Arial-Bold", 10, usable - 24, is_ar)):
        yy = y - 20 - i * 15
        c.drawRightString(W - margin - 12, yy, rtl(line)) if is_ar else c.drawString(margin + 12, yy, line)
    y -= 72

    for heading, bullets in sections:
        ensure(42)
        c.setFillColor(BLUE); c.roundRect(margin, y - 25, usable, 29, 5, fill=1, stroke=0)
        c.setFillColor(WHITE); c.setFont("Arial-Bold", 12)
        c.drawRightString(W - margin - 10, y - 15, rtl(heading)) if is_ar else c.drawString(margin + 10, y - 15, heading)
        y -= 39
        for bullet in bullets:
            lines = wrap(bullet, "Arial", 9.4, usable - 24, is_ar)
            ensure(len(lines) * 14 + 14)
            c.setFillColor(NAVY); c.setFont("Arial-Bold", 10)
            c.drawRightString(W - margin, y, rtl("•")) if is_ar else c.drawString(margin, y, "•")
            c.setFillColor(NAVY); c.setFont("Arial", 9.4)
            for line in lines:
                c.drawRightString(W - margin - 14, y, rtl(line)) if is_ar else c.drawString(margin + 14, y, line)
                y -= 14
            y -= 6
        y -= 6

    if is_ar:
        c.save()
        return
    final = "Avant l'épreuve : revoir distinctions, théories et formules simples. Dans chaque question, évaluer chaque option séparément : le nombre de bonnes réponses varie."
    final_lines = wrap(final, "Arial-Bold", 11, usable - 24, is_ar)
    final_height = max(72, 34 + len(final_lines) * 17)
    ensure(final_height + 20)
    c.setFillColor(LIGHT); c.roundRect(margin, y - final_height, usable, final_height, 8, fill=1, stroke=0)
    c.setFillColor(NAVY); c.setFont("Arial-Bold", 11)
    for i, line in enumerate(final_lines):
        yy = y - 24 - i * 17
        c.drawRightString(W - margin - 12, yy, rtl(line)) if is_ar else c.drawString(margin + 12, yy, line)
    c.save()

build(OUT / "murajaa-saria-cnss-cadre-economique-ar.pdf", "كتيب المراجعة السريعة — إطار اقتصادي CNSS", "ملخص مركز للدفعة المسائية: الاقتصاد الكلي، النظريات والمدارس، الاقتصاد الجزئي، السياسات، الإحصاء، الصندوق، والحساب البسيط.", AR_SECTIONS, True)
build(OUT / "revision-express-cnss-cadre-economique-fr.pdf", "Livret de révision express — Cadre économiste CNSS", "Synthèse ciblée : macroéconomie, écoles et théories, microéconomie, politiques, statistique, CNSS et calculs simples.", FR_SECTIONS, False)
print("Generated rapid-review PDFs in", OUT)
