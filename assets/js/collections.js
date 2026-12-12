/*
 * GeoDex collection data.
 *
 * TARGETS maps each image target inside assets/targets/geodex.mind (by index) to a
 * collection. The order must match the order the marker images were compiled in:
 *
 *   0 fosil-kayu.jpg      4 dolomite.jpg         8 blue-opal.jpg
 *   1 agate.jpg           5 red-jasper.jpg       9 kecubung.jpg
 *   2 serpentine.jpg      6 black-obsidian.jpg  10 fosil-kayu-b.jpg  (2nd viewing angle)
 *   3 chalcedony.jpg      7 marmer.jpg          11 agate-b.jpg       (2nd viewing angle)
 *
 * The source images live in assets/markers/. To add a collection, append its marker
 * to the END of that list, recompile all of them (in order) with the MindAR image
 * target compiler, and add an entry below.
 *
 * `aspect` is the marker image's height / width; it sizes the AR highlight.
 * `trivia` fills the Fun Fact tab. Prices are rough guides quoted from `priceSource`, and
 * `origin` is where the stone is generally found, not where this specimen was collected.
 * `color` tints the spinning 3D crystal on the collection's AR panel.
 */
(function () {
  const dir = (id) => `./assets/collections/${id}`;
  const museum = (id, n) =>
    Array.from({ length: n }, (_, i) => ({
      src: `${dir(id)}/museum-${i + 1}.jpg`,
      caption: i === 0 ? "Koleksi museum" : i === 1 ? "Di etalase museum" : "Sudut pandang lain",
    }));

  const collections = [
    {
      id: "fosil-kayu",
      color: "#9a6b45",
      no: "11",
      name: "Fosil Kayu",
      alias: "Wood Fossil · Petrified Wood",
      category: "Fosil",
      facts: [
        ["Kelompok", "Fosil (permineralisasi)"],
        ["Komposisi", "Silika: kuarsa, kalsedon, opal"],
        ["Kekerasan", "± 7 skala Mohs"],
        ["Sebaran", "Banten, Jambi (Geopark Merangin)"],
      ],
      description: [
        "Fosil kayu adalah sisa batang pohon purba yang telah berubah menjadi batu. Batang pohon yang terkubur cepat oleh endapan lumpur atau abu vulkanik terlindung dari pembusukan, lalu air tanah yang kaya silika meresap ke dalam jaringan kayunya.",
        "Selama jutaan tahun, silika mengendap dan menggantikan sel-sel kayu sedikit demi sedikit. Proses ini disebut permineralisasi. Hasilnya adalah batu yang keras, tetapi pola serat, kulit kayu, bahkan lingkaran tahunnya masih tampak jelas.",
        "Di Indonesia, fosil kayu banyak ditemukan di Banten dan di Geopark Merangin, Jambi, yang menyimpan fosil tumbuhan berumur sekitar 300 juta tahun. Coba perhatikan tekstur serat kayu pada koleksi ini.",
      ],
      trivia: {
        price: "Bahan mentah di Lebak, Banten: Rp5.000 – 10.000 per kg",
        priceSource: "ANTARA, 2013",
        origin: "Banten (Lebak) dan Jambi di Indonesia; Arizona di Amerika Serikat terkenal dengan hutan fosilnya.",
        fact: "Bentuknya kayu, tapi isinya batu: bahan kayunya sudah digantikan silika, jadi fosil kayu tidak bisa dibakar.",
      },
      images: [
        ...museum("fosil-kayu", 2),
        { src: "./images/fosilkayu/fosil_kayu_2.png", caption: "Fosil kayu di alam (referensi)" },
        { src: "./images/fosilkayu/fosil_kayu_3.png", caption: "Penampang batang (referensi)" },
        { src: "./images/fosilkayu/fosil_kayu_1.png", caption: "Contoh potongan fosil kayu (referensi)" },
      ],
    },
    {
      id: "agate",
      color: "#cfe0ea",
      no: "08",
      name: "Agate",
      alias: "Batu Akik",
      category: "Mineral",
      facts: [
        ["Kelompok", "Kalsedon (silika mikrokristalin)"],
        ["Rumus kimia", "SiO₂"],
        ["Kekerasan", "6,5 – 7 skala Mohs"],
        ["Ciri khas", "Pita warna berlapis"],
      ],
      description: [
        "Agate atau akik adalah varietas kalsedon, yaitu kuarsa dengan kristal yang sangat halus sehingga tidak terlihat oleh mata. Ciri khasnya adalah pita-pita warna yang berlapis seperti cincin.",
        "Akik terbentuk di dalam rongga batuan vulkanik. Larutan kaya silika masuk ke rongga tersebut dan mengendap lapis demi lapis. Perbedaan kandungan mineral pada setiap lapisan menghasilkan warna dan corak yang berbeda, sehingga tidak ada dua akik yang benar-benar sama.",
        "Dengan kekerasan 6,5 sampai 7 pada skala Mohs, akik cukup tahan gores sehingga sejak lama dipoles menjadi perhiasan dan batu cincin. Di Indonesia, batu akik sangat populer dan banyak dijumpai di Jawa, Sumatra, dan Kalimantan.",
      ],
      trivia: {
        price: "Bongkahan mentah: sekitar US$4 – 18 per kg",
        priceSource: "Richardson's Rock Ranch, toko batu di AS",
        origin: "Jawa, Sumatra, dan Kalimantan; di dunia banyak dari Brasil, Uruguay, dan India.",
        fact: "Nama agate berasal dari Sungai Achates di Sisilia, Italia, tempat batu ini ditemukan pada zaman Yunani kuno.",
      },
      images: museum("agate", 3),
    },
    {
      id: "serpentine",
      color: "#b5c46e",
      no: "101",
      name: "Serpentine",
      alias: "Serpentin",
      category: "Mineral",
      facts: [
        ["Kelompok", "Silikat magnesium"],
        ["Rumus kimia", "(Mg,Fe)₃Si₂O₅(OH)₄"],
        ["Kekerasan", "2,5 – 5 skala Mohs"],
        ["Ciri khas", "Licin, kilap berminyak"],
      ],
      description: [
        "Serpentine adalah nama sekelompok mineral silikat magnesium yang umumnya berwarna hijau, kekuningan, hingga kecokelatan. Namanya berasal dari bahasa Latin serpens yang berarti ular, karena coraknya sering mirip kulit ular.",
        "Mineral ini terbentuk melalui proses serpentinisasi, yaitu ketika batuan ultrabasa dari mantel bumi seperti peridotit bereaksi dengan air. Permukaannya terasa licin dengan kilap seperti lilin atau berminyak, dan kekerasannya relatif rendah sehingga mudah diukir.",
        "Salah satu jenisnya, krisotil, berbentuk serat halus dan termasuk asbes. Di Indonesia, batuan kaya serpentin dijumpai pada jalur batuan ofiolit di Sulawesi dan Halmahera.",
      ],
      trivia: {
        price: "Bongkahan mentah: sekitar ₹500 – 600 per kg",
        priceSource: "IndiaMART, lapak grosir di India",
        origin: "Jalur ofiolit di Sulawesi dan Halmahera, serta Karangsambung di Kebumen, Jawa Tengah.",
        fact: "Serpentine adalah batu resmi negara bagian California, Amerika Serikat, sejak 1965.",
      },
      images: museum("serpentine", 2),
    },
    {
      id: "chalcedony",
      color: "#e9d6a8",
      no: "46",
      name: "Chalcedony",
      alias: "Kalsedon",
      category: "Mineral",
      facts: [
        ["Kelompok", "Silika mikrokristalin"],
        ["Rumus kimia", "SiO₂"],
        ["Kekerasan", "6,5 – 7 skala Mohs"],
        ["Ciri khas", "Kilap lilin, agak tembus cahaya"],
      ],
      description: [
        "Chalcedony atau kalsedon adalah bentuk silika yang tersusun dari kristal kuarsa berukuran sangat halus, hanya terlihat dengan mikroskop. Karena itu permukaannya tidak berkilau seperti kaca, melainkan berkilap lilin dan sedikit tembus cahaya.",
        "Kalsedon terbentuk dari larutan silika yang mengendap di rongga dan retakan batuan, sering kali membentuk permukaan membulat seperti buah anggur atau berlapis-lapis seperti pada koleksi ini.",
        "Kalsedon adalah keluarga besar bagi banyak batu mulia populer. Akik, carnelian, dan krisopras sebenarnya adalah varietas kalsedon dengan warna dan corak yang berbeda. Museum ini juga memamerkan beberapa spesimen kalsedon lainnya.",
      ],
      trivia: {
        price: "Sudah jadi cincin akik: Rp300 ribu – 1 juta",
        priceSource: "ANTARA, perajin Pacitan, 2013",
        origin: "Pacitan dan Garut di Indonesia; di dunia antara lain dari India, Brasil, dan Turki.",
        fact: "Orang Romawi kuno mengukir kalsedon menjadi stempel karena lilin panas tidak mudah menempel di permukaannya.",
      },
      images: museum("chalcedony", 2),
    },
    {
      id: "dolomite",
      color: "#efe8dc",
      no: "23",
      name: "Dolomite",
      alias: "Dolomit",
      category: "Mineral karbonat",
      facts: [
        ["Rumus kimia", "CaMg(CO₃)₂"],
        ["Kekerasan", "3,5 – 4 skala Mohs"],
        ["Uji asam", "Bereaksi lemah dengan HCl encer"],
        ["Kegunaan", "Pupuk, bahan bangunan, industri"],
      ],
      description: [
        "Dolomit adalah mineral karbonat yang mengandung kalsium dan magnesium. Mineral ini juga membentuk batuan yang disebut batu dolomit, biasanya berwarna putih, abu-abu, atau krem.",
        "Dolomit umumnya terbentuk ketika batu gamping yang kaya kalsium dialiri larutan kaya magnesium, sehingga sebagian kalsiumnya tergantikan. Proses ini disebut dolomitisasi. Bedanya dengan kalsit: dolomit hanya bereaksi lemah ketika ditetesi asam klorida encer, sedangkan kalsit langsung berbuih.",
        "Di Indonesia, dolomit banyak ditambang di Jawa Timur, misalnya di Gresik dan Tuban. Dolomit yang dihaluskan dipakai sebagai pupuk untuk menetralkan tanah asam, juga sebagai bahan bangunan dan bahan baku industri.",
      ],
      trivia: {
        price: "Bentuk pupuk: Rp66.000 – 150.000 per karung 50 kg",
        priceSource: "harga.web.id, Maret 2026",
        origin: "Gresik dan Tuban di Jawa Timur; di dunia terkenal dari Pegunungan Dolomites, Italia.",
        fact: "Namanya diambil dari Déodat de Dolomieu, ahli geologi Prancis yang meneliti batuan ini pada abad ke-18.",
      },
      images: museum("dolomite", 2),
    },
    {
      id: "red-jasper",
      color: "#c0463a",
      no: "90",
      name: "Red Jasper",
      alias: "Jasper Merah",
      category: "Mineral",
      facts: [
        ["Kelompok", "Silika mikrokristalin"],
        ["Pewarna", "Oksida besi (hematit)"],
        ["Kekerasan", "6,5 – 7 skala Mohs"],
        ["Ciri khas", "Opak, merah bata"],
      ],
      description: [
        "Red jasper adalah jasper berwarna merah. Jasper merupakan batuan silika berbutir sangat halus yang bersifat opak, artinya sama sekali tidak tembus cahaya, berbeda dengan kalsedon yang agak tembus cahaya.",
        "Warna merahnya berasal dari kandungan oksida besi, terutama hematit, yang terperangkap ketika silika mengeras. Jasper dapat mengandung hingga dua puluh persen mineral lain, sehingga warnanya sangat beragam: merah, kuning, cokelat, hijau, hingga pola campuran seperti jasper Panca Warna yang juga dipamerkan di museum ini.",
        "Karena keras dan mudah dipoles, red jasper sejak zaman kuno dipakai sebagai perhiasan, cap, dan benda hiasan.",
      ],
      trivia: {
        price: "Bongkahan mentah asal Jawa: sekitar €3 – 4 per kg",
        priceSource: "Mikon, toko mineral di Jerman",
        origin: "Jawa bagian selatan, terutama di daerah batuan vulkanik tua; juga India dan Afrika Selatan.",
        fact: "Orang Mesir kuno membuat jimat simpul Isis dari jasper merah untuk melindungi orang yang meninggal.",
      },
      images: museum("red-jasper", 2),
    },
    {
      id: "black-obsidian",
      color: "#2b2a33",
      no: "81",
      name: "Black Obsidian",
      alias: "Obsidian Hitam",
      category: "Mineraloid",
      facts: [
        ["Jenis", "Kaca vulkanik alami"],
        ["Komposisi", "± 70 – 75% silika, amorf"],
        ["Kekerasan", "5 – 5,5 skala Mohs"],
        ["Ciri khas", "Pecahan konkoidal yang tajam"],
      ],
      description: [
        "Obsidian adalah kaca vulkanik alami. Batu ini terbentuk ketika lava yang kaya silika mendingin sangat cepat, sehingga atom-atomnya tidak sempat tersusun menjadi kristal. Karena tidak memiliki struktur kristal, obsidian digolongkan sebagai mineraloid.",
        "Jika dipecah, obsidian menghasilkan pecahan melengkung seperti cangkang kerang yang disebut pecahan konkoidal. Tepiannya bisa sangat tajam, sehingga manusia prasejarah memakainya sebagai pisau dan mata panah.",
        "Di Indonesia, alat-alat batu dari obsidian ditemukan di sejumlah situs prasejarah di kawasan Bandung dan Garut, Jawa Barat. Warna hitamnya berasal dari butiran mineral mikroskopis yang tersebar di dalam kaca.",
      ],
      trivia: {
        price: "Bongkahan mentah: sekitar US$4 – 22 per kg",
        priceSource: "Richardson's Rock Ranch, toko batu di AS",
        origin: "Kawasan Garut dan Nagreg di Jawa Barat; juga Meksiko, Islandia, dan Amerika Serikat.",
        fact: "Pecahan obsidian bisa lebih tajam dari pisau bedah baja, karena tepinya hanya setebal beberapa nanometer.",
      },
      images: museum("black-obsidian", 2),
    },
    {
      id: "marmer",
      color: "#eadfe4",
      no: "60",
      name: "Marmer",
      alias: "Marble · Pualam",
      category: "Batuan metamorf",
      facts: [
        ["Batuan asal", "Batu gamping / dolomit"],
        ["Mineral utama", "Kalsit (CaCO₃)"],
        ["Kekerasan", "± 3 skala Mohs"],
        ["Kegunaan", "Lantai, patung, ornamen"],
      ],
      description: [
        "Marmer atau pualam adalah batuan metamorf, yaitu batuan yang berubah akibat panas dan tekanan tinggi di dalam bumi. Batuan asalnya adalah batu gamping atau dolomit.",
        "Saat mengalami metamorfosis, butiran kalsit di dalam batu gamping tumbuh kembali menjadi kristal-kristal yang saling mengunci. Pengotor seperti lempung, oksida besi, atau grafit membentuk urat dan corak warna yang khas pada setiap bongkah marmer.",
        "Marmer relatif lunak sehingga mudah dipahat dan dipoles, karena itu banyak dipakai untuk patung, lantai, dan ornamen. Salah satu sentra marmer terkenal di Indonesia adalah Tulungagung, Jawa Timur.",
      ],
      trivia: {
        price: "Marmer Tulungagung: Rp180.000 – 400.000 per slab",
        priceSource: "Brighton, April 2026",
        origin: "Tulungagung di Jawa Timur; di dunia terkenal dari Carrara, Italia.",
        fact: "Patung David karya Michelangelo dipahat dari satu balok marmer Carrara setinggi lebih dari 5 meter.",
      },
      images: museum("marmer", 2),
    },
    {
      id: "blue-opal",
      color: "#4d86c6",
      no: "42",
      name: "Blue Opal",
      alias: "Opal Biru",
      category: "Mineraloid",
      facts: [
        ["Komposisi", "SiO₂·nH₂O (silika berair)"],
        ["Kadar air", "± 3 – 21%"],
        ["Kekerasan", "5,5 – 6,5 skala Mohs"],
        ["Ciri khas", "Permainan warna (play-of-color)"],
      ],
      description: [
        "Opal adalah silika yang tidak memiliki struktur kristal dan mengandung air di dalamnya, sehingga digolongkan sebagai mineraloid. Opal terbentuk dari larutan silika yang mengisi celah dan rongga batuan, lalu mengeras dengan sangat perlahan.",
        "Pada opal mulia, butiran silika berbentuk bola-bola mikroskopis yang tersusun rapi. Susunan ini membiaskan cahaya sehingga muncul kilatan warna-warni yang berubah ketika batu digerakkan, dikenal sebagai play-of-color.",
        "Karena mengandung air, opal sensitif terhadap panas dan udara yang terlalu kering, yang dapat membuatnya retak. Di Indonesia, opal terkenal berasal dari Banten dan dikenal dengan nama kalimaya.",
      ],
      trivia: {
        price: "Opal kalimaya pilihan pernah dihargai sekitar Rp60 juta",
        priceSource: "Republika, 2015. Opal biasa jauh lebih murah",
        origin: "Opal Indonesia terkenal dari Lebak, Banten; opal biru banyak berasal dari Peru.",
        fact: "Opal juga ada di Mars! Wahana NASA menemukan endapannya dari orbit pada tahun 2008.",
      },
      images: museum("blue-opal", 2),
    },
    {
      id: "kecubung",
      color: "#9a5fe0",
      no: "33",
      name: "Kecubung",
      alias: "Amethyst",
      category: "Mineral",
      facts: [
        ["Kelompok", "Kuarsa"],
        ["Rumus kimia", "SiO₂"],
        ["Kekerasan", "7 skala Mohs"],
        ["Pewarna", "Besi + radiasi alami"],
      ],
      description: [
        "Kecubung atau amethyst adalah kuarsa berwarna ungu. Kristalnya berbentuk prisma segi enam dengan ujung meruncing, seperti yang terlihat pada spesimen ini.",
        "Warna ungunya berasal dari sedikit unsur besi di dalam kristal yang terkena radiasi alami dari batuan di sekitarnya. Jika dipanaskan, warna ungu ini dapat memudar dan berubah menjadi kuning, menjadi batu yang dikenal sebagai citrine. Paparan sinar matahari yang lama juga dapat membuat warnanya pudar.",
        "Dengan kekerasan 7 pada skala Mohs, kecubung cukup tahan gores untuk dijadikan perhiasan. Di Indonesia, kecubung dikenal luas dan banyak berasal dari Kalimantan.",
      ],
      trivia: {
        price: "Per butir: puluhan ribu sampai jutaan rupiah",
        priceSource: "IDN Times, 2025. Tergantung warna dan kejernihan",
        origin: "Kalimantan di Indonesia; di dunia banyak dari Brasil, Uruguay, dan Zambia.",
        fact: "Amethyst berasal dari kata Yunani amethystos, artinya tidak mabuk. Dulu batu ini dipercaya mencegah mabuk.",
      },
      images: museum("kecubung", 2),
    },
  ];

  for (const c of collections) c.thumb = `${dir(c.id)}/thumb.jpg`;

  const TARGETS = [
    { collection: "fosil-kayu", aspect: 265 / 1024 },
    { collection: "agate", aspect: 249 / 1024 },
    { collection: "serpentine", aspect: 251 / 1024 },
    { collection: "chalcedony", aspect: 263 / 1024 },
    { collection: "dolomite", aspect: 271 / 1024 },
    { collection: "red-jasper", aspect: 282 / 1024 },
    { collection: "black-obsidian", aspect: 263 / 1024 },
    { collection: "marmer", aspect: 299 / 1024 },
    { collection: "blue-opal", aspect: 265 / 1024 },
    { collection: "kecubung", aspect: 280 / 1024 },
    { collection: "fosil-kayu", aspect: 265 / 1024 },
    { collection: "agate", aspect: 258 / 1024 },
  ];

  window.GEODEX = { collections, targets: TARGETS };
})();
