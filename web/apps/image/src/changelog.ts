import type { LocalizedChangelog } from "@holi/configs/changelogs";

export const imageChangelog: LocalizedChangelog = {
  en: [
    { version: "0.3.0", date: "2026-12-30", changes: ["Each image now keeps its own size: Download all no longer applies the selected image's width to the rest", "Added a button that applies one width to every image without enlarging the smaller ones", "Exports in the same format and size are never heavier than the original; when re-encoding does not help, the picture data stays intact and only its metadata is removed"] },
    { version: "0.2.1", date: "2026-09-02", changes: ["Fitted the primary workspace to the viewport with a compact introduction and internally scrolling panels", "Reserved bottom space so the shared utility dock no longer covers workspace controls"] },
    { version: "0.2.0", date: "2026-09-02", changes: ["Added the transparent chameleon sketch as Image's quiet product identity", "Removed the long marketing and FAQ sections so the tool opens directly into its workspace", "Kept every image operation local and preserved the seven-language interface"] },
    { version: "0.1.0", date: "2026-09-02", changes: ["Released one local workspace for optimize, resize, crop, convert, and clean operations", "Added multi-image comparison, batch ZIP export, and newly encoded outputs that do not copy source metadata", "Published the privacy label, Shadow Log, and complete interface in all seven Holi languages"] },
  ],
  es: [
    { version: "0.3.0", date: "2026-12-30", changes: ["Cada imagen conserva su propio tamaño: Descargar todas ya no aplica a las demás el ancho de la imagen activa", "Añadido un botón para aplicar un mismo ancho a todas sin agrandar las más pequeñas", "Las exportaciones con el mismo formato y tamaño nunca pesan más que el original; si codificar de nuevo no ayuda, la imagen queda intacta y solo se quitan sus metadatos"] },
    { version: "0.2.1", date: "2026-09-02", changes: ["Ajustado el workspace principal al viewport con una introducción compacta y paneles con scroll interno", "Reservado espacio inferior para que el dock compartido no cubra los controles del workspace"] },
    { version: "0.2.0", date: "2026-09-02", changes: ["Añadido el sketch transparente del camaleón como identidad discreta de Image", "Eliminadas las secciones largas de marketing y preguntas para entrar directamente al workspace", "Conservadas todas las operaciones en local y la interfaz en siete idiomas"] },
    { version: "0.1.0", date: "2026-09-02", changes: ["Publicado un espacio local para optimizar, redimensionar, recortar, convertir y limpiar", "Añadidas comparación de varias imágenes, exportación ZIP y salidas nuevas sin copiar metadatos del origen", "Publicadas la etiqueta de privacidad, el Shadow Log y la interfaz completa en los siete idiomas de Holi"] },
  ],
  zh: [
    { version: "0.3.0", date: "2026-12-30", changes: ["每张图像保留各自的尺寸：“下载全部”不再把当前图像的宽度应用到其他图像", "新增按钮，可将同一宽度应用于全部图像，且不会放大较小的图像", "格式和尺寸不变时，导出文件不会比原文件更大；重新编码无益时保留图像数据，仅移除元数据"] },
    { version: "0.2.1", date: "2026-09-02", changes: ["通过紧凑介绍和内部滚动面板，让主工作区适配视口", "预留底部空间，避免共享工具栏遮挡工作区控件"] },
    { version: "0.2.0", date: "2026-09-02", changes: ["加入透明变色龙素描，作为 Image 的低调产品标识", "移除冗长营销与常见问题区块，打开后直接进入工作区", "保留全部本地图片操作与七语言界面"] },
    { version: "0.1.0", date: "2026-09-02", changes: ["发布用于优化、缩放、裁剪、转换和清理的本地工作区", "加入多图比较、ZIP 批量导出以及不复制源元数据的新编码输出", "以 Holi 七种语言发布隐私标签、Shadow Log 和完整界面"] },
  ],
  hi: [
    { version: "0.3.0", date: "2026-12-30", changes: ["हर इमेज अब अपना आकार रखती है: सभी डाउनलोड करने पर चुनी हुई इमेज की चौड़ाई बाकी पर लागू नहीं होती", "छोटी इमेज को बड़ा किए बिना सभी पर एक चौड़ाई लगाने का बटन जोड़ा", "समान फ़ॉर्मेट और आकार वाला एक्सपोर्ट अब मूल से भारी नहीं होता; ज़रूरत पर इमेज डेटा वैसा ही रहता है और केवल मेटाडेटा हटता है"] },
    { version: "0.2.1", date: "2026-09-02", changes: ["संक्षिप्त परिचय और अंदर स्क्रॉल होने वाले पैनलों के साथ मुख्य वर्कस्पेस को व्यूपोर्ट में फिट किया", "साझा यूटिलिटी डॉक को वर्कस्पेस नियंत्रण ढकने से रोकने के लिए नीचे जगह सुरक्षित की"] },
    { version: "0.2.0", date: "2026-09-02", changes: ["Image की शांत पहचान के लिए पारदर्शी गिरगिट स्केच जोड़ा", "लंबे मार्केटिंग और FAQ भाग हटाकर सीधे वर्कस्पेस में प्रवेश रखा", "सभी इमेज क्रियाएँ स्थानीय और सात भाषाओं का इंटरफ़ेस सुरक्षित रखा"] },
    { version: "0.1.0", date: "2026-09-02", changes: ["ऑप्टिमाइज़, रीसाइज़, क्रॉप, कन्वर्ट और क्लीन के लिए लोकल वर्कस्पेस जारी किया", "कई इमेज की तुलना, ZIP बैच एक्सपोर्ट और स्रोत मेटाडेटा के बिना नया एनकोड जोड़ा", "सातों Holi भाषाओं में प्राइवेसी लेबल, Shadow Log और पूरा इंटरफ़ेस प्रकाशित किया"] },
  ],
  ar: [
    { version: "0.3.0", date: "2026-12-30", changes: ["تحتفظ كل صورة بحجمها: لم يعد تنزيل الكل يطبق عرض الصورة المحددة على البقية", "إضافة زر لتطبيق عرض واحد على كل الصور من دون تكبير الأصغر", "لا يزيد حجم التصدير بالصيغة والأبعاد نفسها عن الأصل؛ وعند الحاجة تبقى بيانات الصورة كما هي وتُزال بياناتها الوصفية فقط"] },
    { version: "0.2.1", date: "2026-09-02", changes: ["ملاءمة مساحة العمل الأساسية مع نافذة العرض عبر مقدمة مدمجة ولوحات بتمرير داخلي", "حجز مساحة سفلية حتى لا يغطي شريط الأدوات المشترك عناصر التحكم"] },
    { version: "0.2.0", date: "2026-09-02", changes: ["إضافة رسم حرباء شفاف كهوية هادئة لـ Image", "إزالة أقسام التسويق والأسئلة الطويلة للدخول مباشرة إلى مساحة العمل", "الإبقاء على كل عمليات الصور محلية وعلى الواجهة باللغات السبع"] },
    { version: "0.1.0", date: "2026-09-02", changes: ["إطلاق مساحة محلية للتحسين وتغيير الحجم والاقتصاص والتحويل والتنظيف", "إضافة مقارنة عدة صور وتصدير ZIP ونتائج معاد ترميزها دون نسخ بيانات المصدر", "نشر ملصق الخصوصية وShadow Log والواجهة الكاملة بلغات Holi السبع"] },
  ],
  bn: [
    { version: "0.3.0", date: "2026-12-30", changes: ["প্রতিটি ছবি এখন নিজের মাপ রাখে: সব ডাউনলোড করলে নির্বাচিত ছবির প্রস্থ অন্যগুলোতে বসে না", "ছোট ছবি বড় না করে সবগুলোতে একই প্রস্থ দেওয়ার বোতাম যোগ করা হয়েছে", "একই ফরম্যাট ও মাপের এক্সপোর্ট মূলের চেয়ে ভারী হয় না; প্রয়োজনে ছবির ডেটা অক্ষত থাকে এবং শুধু মেটাডেটা সরানো হয়"] },
    { version: "0.2.1", date: "2026-09-02", changes: ["সংক্ষিপ্ত পরিচিতি ও ভেতরে স্ক্রলযোগ্য প্যানেল দিয়ে মূল ওয়ার্কস্পেসকে ভিউপোর্টে মানানসই করা হয়েছে", "শেয়ার্ড ইউটিলিটি ডক যেন ওয়ার্কস্পেস কন্ট্রোল ঢেকে না দেয়, তাই নিচে স্থায়ী জায়গা রাখা হয়েছে"] },
    { version: "0.2.0", date: "2026-09-02", changes: ["Image-এর শান্ত পরিচয় হিসেবে স্বচ্ছ গিরগিটি স্কেচ যোগ করা হয়েছে", "লম্বা মার্কেটিং ও FAQ অংশ সরিয়ে সরাসরি ওয়ার্কস্পেসে প্রবেশ রাখা হয়েছে", "সব ছবি অপারেশন লোকাল এবং সাত ভাষার ইন্টারফেস অপরিবর্তিত রাখা হয়েছে"] },
    { version: "0.1.0", date: "2026-09-02", changes: ["অপ্টিমাইজ, রিসাইজ, ক্রপ, কনভার্ট ও ক্লিনের লোকাল ওয়ার্কস্পেস প্রকাশ", "একাধিক ছবি তুলনা, ZIP ব্যাচ এক্সপোর্ট ও উৎস মেটাডেটা ছাড়া নতুন এনকোড যোগ", "Holi-এর সাত ভাষায় গোপনীয়তা লেবেল, Shadow Log ও পূর্ণ ইন্টারফেস প্রকাশ"] },
  ],
  pt: [
    { version: "0.3.0", date: "2026-12-30", changes: ["Cada imagem mantém o próprio tamanho: Baixar todas não aplica mais a largura da imagem ativa às demais", "Adicionado um botão para aplicar a mesma largura a todas sem ampliar as menores", "Exportações no mesmo formato e tamanho nunca ficam mais pesadas que o original; quando recodificar não ajuda, a imagem fica intacta e só os metadados são removidos"] },
    { version: "0.2.1", date: "2026-09-02", changes: ["Ajustado o workspace principal ao viewport com uma introdução compacta e painéis com rolagem interna", "Reservado espaço inferior para que o dock compartilhado não cubra os controles do workspace"] },
    { version: "0.2.0", date: "2026-09-02", changes: ["Adicionado o sketch transparente do camaleão como identidade discreta do Image", "Removidas as seções longas de marketing e perguntas para entrar direto no workspace", "Mantidas todas as operações locais e a interface nos sete idiomas"] },
    { version: "0.1.0", date: "2026-09-02", changes: ["Lançado um espaço local para otimizar, redimensionar, recortar, converter e limpar", "Adicionadas comparação de várias imagens, exportação ZIP e saídas recodificadas sem copiar metadados da origem", "Publicados rótulo de privacidade, Shadow Log e interface completa nos sete idiomas da Holi"] },
  ],
};
