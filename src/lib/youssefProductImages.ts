import type { Candidate } from './youssefLookup';

export type VerifiedProductImage = {
  code: string;
  name: string;
  imageUrl: string;
  productUrl: string | null;
  source: string;
};

// Only exact SKU rows approved as a visual match in Dawaa's reviewed image library.
export const verifiedProductImages: VerifiedProductImage[] = [
  {"code":"71276","name":"Cerave Moisturising Lotion 473 ml","imageUrl":"https://ashourpharmacy.com/uploads/products/drdawood-product-1453-1454-bd19011028.jpg","productUrl":"https://www.ashourpharmacy.com/en/products/cera-ve-moisturizing-lotion-473ml","source":"صيدلية مصرية – عاشور"},
  {"code":"71258","name":"cerave moisturizing lotion 236 ml","imageUrl":"https://www.cerave.eg/-/media/project/loreal/brand-sites/cerave/americas/eg/latest_pdp_images/moisturizing_lotion/moisturising-lotion-236ml-lg.jpg?rev=4e77c4285e384b3886263e295c6b8218","productUrl":"https://www.cerave.eg/en/skincare/moisturizers/daily-moisturizing-lotion","source":"رسمي – مصر"},
  {"code":"71254","name":"cerave moustrizing cream 177 ml","imageUrl":"https://www.cerave.eg/-/media/project/loreal/brand-sites/cerave/americas/eg/resized-pdp-packshot-images/onedrive_1_8-23-2022/moisturising-cream/177ml/moisturising-cream-177ml-sm.png?rev=8e86b16cbd53491d8bef49b3d19fcdd9","productUrl":"https://www.cerave.eg/en/skincare/moisturizers/moisturizing-cream","source":"رسمي – مصر"},
  {"code":"82978","name":"cerave oil control face fluid spf50  50ml","imageUrl":"https://www.cerave.eg/-/media/project/loreal/brand-sites/cerave/americas/eg/products/suncare/dry-touch/en/dry-touch-en-1-lg.webp?rev=f5946bb7b1cf4eb79977a6a3e5e6ddaf&sc_lang=en","productUrl":"https://www.cerave.eg/en/skincare/suncare/invisible-dry-touch-fluid-sunscreen-spf-50-plus","source":"رسمي – مصر"},
  {"code":"74695","name":"cerave salicylic acid SA SMOOTHING cleanser 236 ML","imageUrl":"https://eg.sohaticare.com/cdn/shop/files/d10a3da28ce85849f72e69f16339c45a.jpg?v=1698313593","productUrl":"https://eg.sohaticare.com/products/cerave-salicylic-acid-wash-236-ml","source":"بارافارماسي – مصر"},
  {"code":"73957","name":"Eucerin DermPurifyer Cleansing Gel 200ml","imageUrl":"https://images-1.eucerin.com/~/media/eucerin%20relaunch%20media/eucerin/local/me/products/dermo-purifyer/dermo-purifyer-oil-control-cleansing-gel-eucerin-me-packshot.jpeg","productUrl":"https://www.en.eucerin-me.com/products/dermopure-clinical/dermopurifyer-cleansing-gel","source":"رسمي – الشرق الأوسط"},
  {"code":"83676","name":"eucerin hyal flr moisture booster 30ml","imageUrl":"https://images-1.eucerin.com/~/media/eucerin%20relaunch%20media/media-center-items/f/9/8/ec629958a1d148358762647a2de93569-screen.jpg","productUrl":"https://www.en.eucerin-me.com/products/hyaluron-filler/moisture-booster","source":"رسمي – الشرق الأوسط"},
  {"code":"74857","name":"eucerin sun ultra light fluid +50 50ml","imageUrl":"https://www.bloompharmacy.com/cdn/shop/files/05_1.jpg?v=1790089299","productUrl":"https://www.bloompharmacy.com/products/eucerin-sun-face-hydro-protect-ultra-light-fluid-spf-50-50ml","source":"صيدلية مصرية – بلوم"},
  {"code":"48988","name":"ISIS SECALIA A.H.A 200 ML","imageUrl":"https://www.isispharma.co/wp-content/uploads/sites/4/2020/01/aha.png","productUrl":"https://www.isispharma.co/producto/secalia-a-h-a/","source":"رسمي – كولومبيا"},
  {"code":"82294","name":"isisoharma glyco-a post peeling","imageUrl":"https://www.isispharma.com/wp-content/uploads/2020/12/Glyco-A-Post-Peeling-1.png","productUrl":"https://www.isispharma.com/en/product/post-peeling/","source":"رسمي – عالمي"},
  {"code":"79901","name":"capixy 7 vials for hair","imageUrl":"https://e-majestic.com/cdn/shop/files/1.png?v=1773308127","productUrl":"https://e-majestic.com/collections/all-products/products/capixy-anti-hair-loss-vials-70ml","source":"رسمي – Majestic مصر"},
  {"code":"80077","name":"capixy hair conditioner 250ml","imageUrl":"https://e-majestic.com/cdn/shop/files/conditinoerwhbg.png?v=1773308281","productUrl":"https://e-majestic.com/products/capixy-hair-hydrating-conditioner-250ml","source":"رسمي – Majestic مصر"},
  {"code":"73311","name":"CAPIXY INTENSE SPRAY","imageUrl":"https://e-majestic.com/cdn/shop/files/1.jpg-3.png?v=1773308518","productUrl":"https://e-majestic.com/products/capixy-intense-tonic-spray-125ml","source":"رسمي – Majestic مصر"},
  {"code":"73312","name":"CAPIXY SHAMPOO","imageUrl":"https://e-majestic.com/cdn/shop/files/1_jpg.png?v=1773308645","productUrl":"https://e-majestic.com/products/capixy-shampoo-250ml","source":"رسمي – Majestic مصر"},
  {"code":"84013","name":"VACATION AQUA REPAIR BODY MILK 300ML","imageUrl":"https://e-majestic.com/cdn/shop/files/body_milk.png?v=1780913866","productUrl":"https://e-majestic.com/products/vacation-body-milk","source":"رسمي – Majestic مصر"},
  {"code":"84178","name":"vacation glycolic acid serum NAD 30 ML","imageUrl":"https://www.bloompharmacy.com/cdn/shop/files/vacation-pro-series-glycolic-acid-serum-30ml-2587815.jpg?v=1797349749","productUrl":"https://www.bloompharmacy.com/products/vacation-pro-series-glycolic-acid-serum-30ml","source":"صيدلية مصرية – بلوم"},
  {"code":"83055","name":"Vacation roll in  HONEY & MILK","imageUrl":"https://cdn.shopify.com/s/files/1/0588/7495/3799/files/honey_milk_d626f438-cceb-4d17-972d-64c53240db41.png?v=1767270632","productUrl":"https://e-majestic.com/products/vacation-honey-milk-whitening-deodorant-50-ml","source":"رسمي – Majestic مصر"},
  {"code":"83049","name":"Vacation roll in offer 1+1 OUD","imageUrl":"https://cdn.shopify.com/s/files/1/0588/7495/3799/files/WhatsAppImage2025-10-02at20.55.11_2.jpg?v=1793099780","productUrl":"https://e-majestic.com/products/2-vacation-arabian-oud-whitening-deodorant-50-ml-2","source":"رسمي – Majestic مصر"},
  {"code":"83053","name":"Vacation roll in offer 1+1 PEARL & ROSE","imageUrl":"https://balbaapharmacies.com/wp-content/uploads/2026/02/54954.webp","productUrl":"https://balbaapharmacies.com/product/vacation-roll-on-whitening-deodorant-pearlrose-50ml11off/","source":"صيدلية مصرية – بلبع"},
  {"code":"83050","name":"Vacation roll in offer 1+1 PINA COLADA","imageUrl":"https://cdn.shopify.com/s/files/1/0588/7495/3799/files/2pinacoladapromopack.png?v=1793099985","productUrl":"https://e-majestic.com/products/2-vacation-pina-colada-whitening-deodorant-50-ml","source":"رسمي – Majestic مصر"},
  {"code":"83054","name":"Vacation roll in offer 1+1 TRIPLE DIFFUSION","imageUrl":"https://e-majestic.com/cdn/shop/files/triplediffusion_62900653-f774-4847-8937-10999f35f7cc.png?v=1766073450","productUrl":"https://e-majestic.com/ar/products/2-vacation-triple-diffusion-whitening-deodorant-50-ml","source":"رسمي – Majestic مصر (الصورة)؛ محيي الدين (فهرس)"},
  {"code":"74837","name":"Vacation sebio control acne prone skin cream 60 ml","imageUrl":"https://cdn.shopify.com/s/files/1/0588/7495/3799/files/WhatsApp_Image_2025-11-09_at_3.54.00_PM.jpg?v=1773054345","productUrl":"https://e-majestic.com/products/vacation-facial-clear-cream-60ml","source":"رسمي – Majestic مصر"},
  {"code":"82107","name":"VACATION SUN SCREEN CREAM","imageUrl":"https://cdn.shopify.com/s/files/1/0588/7495/3799/files/cream_453b6389-c6c0-43ba-9ac9-4ba0535b2bf1.png?v=1785856115","productUrl":"https://e-majestic.com/products/vacation-sunscreen-cream-60ml","source":"رسمي – Majestic مصر"},
  {"code":"79813","name":"vacation sunscreen cream gel 60ML","imageUrl":"https://cdn.shopify.com/s/files/1/0588/7495/3799/files/cream_gel.png?v=1785856472","productUrl":"https://e-majestic.com/products/vacation-sunscreen-pure-touch-hydro-gel-60-ml","source":"رسمي – Majestic مصر"},
  {"code":"75072","name":"vacation whiteing facial cleansing foam 200ml","imageUrl":"https://cdn.shopify.com/s/files/1/0588/7495/3799/files/whitening-foam.png?v=1773055244","productUrl":"https://e-majestic.com/products/vacation-whitening-facial-cleansing-foam-200ml","source":"رسمي – Majestic مصر"},
  {"code":"74288","name":"Vacation Whitening Cream 60ml","imageUrl":"https://alfouadpharmacies.com/cdn/shop/files/Vacation-Whitening-Cream-60ML.webp?v=1754297075&width=1946","productUrl":"https://alfouadpharmacies.com/products/vacation-whitening-cream-60ml","source":"صيدلية مصرية – الفؤاد"},
  {"code":"74902","name":"Vacation Whitening day Gel 60 ml","imageUrl":"https://cdn.shopify.com/s/files/1/0588/7495/3799/files/day_gel.png?v=1773055360","productUrl":"https://e-majestic.com/products/vacation-whitening-cream-60ml","source":"رسمي – Majestic مصر"},
  {"code":"83492","name":"VACATION WRINKLESS ANTI AGING JELLY CREAM 60 ML","imageUrl":"https://cdn.shopify.com/s/files/1/0588/7495/3799/files/jelly_c5b5b5b0-3691-4ea5-9c1a-c14471844dc6.png?v=1788354816","productUrl":"https://e-majestic.com/products/vacation-wrinkless-anti-aging-jelly-cream-60-gm","source":"رسمي – Majestic مصر"},
  {"code":"78646","name":"clary anti dandruff shampoo 300 ml","imageUrl":"https://cdn.shopify.com/s/files/1/0601/5438/0518/files/Shampoo.png?v=1746698114","productUrl":"https://shop.parkvillepharma.com/products/clary-antidandruff-shampoo-320-ml","source":"رسمي – Parkville مصر"},
  {"code":"71225","name":"Clary hair fall control serum","imageUrl":"https://cdn.shopify.com/s/files/1/0601/5438/0518/files/2_f3bbaaf6-4640-4ccd-9386-16c7ad8ff1c6.png?v=1733876006","productUrl":"https://shop.parkvillepharma.com/products/clary-serum-100ml","source":"رسمي – Parkville مصر"},
  {"code":"81698","name":"CLARY SPRAY 200 ML","imageUrl":"https://cdn.shopify.com/s/files/1/0601/5438/0518/files/CLARYHairFallControlSpray.png?v=1749981686","productUrl":"https://shop.parkvillepharma.com/products/clary-hair-fall-control-spray-200-ml","source":"رسمي – Parkville مصر"},
  {"code":"79490","name":"twist and go hair lotion 250 ml","imageUrl":"https://twistandgo.net/cdn/shop/files/02_5b3d83de-cda9-42a5-9ae8-ce54423b55a1.png?v=1790026388","productUrl":"https://twistandgo.net/en/products/twist-go-anti-hair-loss-lotion-250-ml","source":"رسمي – Twist & Go مصر"},
  {"code":"81603","name":"twist and go leave in 250 gm","imageUrl":"https://twistandgo.net/cdn/shop/files/08.png?v=1790026569","productUrl":"https://twistandgo.net/en/products/twist-go-whipped-cream-leave-in-250gm-intensely-repairing-smooth-formula","source":"رسمي – Twist & Go مصر"},
  {"code":"79256","name":"twist go eye lash serum 10 ml","imageUrl":"https://twistandgo.net/cdn/shop/files/05.png?v=1790026597","productUrl":"https://twistandgo.net/en/products/intense-lash-power-serum-10ml","source":"رسمي – Twist & Go مصر"},
  {"code":"82780","name":"twist&go hair serum dry touch 60ml","imageUrl":"https://twistandgo.net/cdn/shop/files/X1.png?v=1790026430","productUrl":"https://twistandgo.net/en/products/twist-go-hair-serum-dry-touch-60-ml","source":"رسمي – Twist & Go مصر"},
  {"code":"75948","name":"twist&go length intensive treatment lotion 125ml","imageUrl":"https://twistandgo.net/cdn/shop/files/04_d2ec3c81-1681-47f2-9cc7-f2256f909bff.png?v=1790026448","productUrl":"https://twistandgo.net/en/products/twist-go-length-intensive-treatment-lotion-125ml","source":"رسمي – Twist & Go مصر"},
  {"code":"81010","name":"Twist&Go Organic Oils for hair growth and vol","imageUrl":"https://twistandgo.net/cdn/shop/files/03_38d595bc-fb77-47c0-ac1a-f697673afebd.png?v=1790026619","productUrl":"https://twistandgo.net/en/products/organic-oils-stimulator","source":"رسمي – Twist & Go مصر"},
  {"code":"74261","name":"Soralone Skin Cream 60 ml","imageUrl":"https://taypharmacies.com/wp-content/uploads/2023/01/136532.jpg","productUrl":"https://taypharmacies.com/en/product/814894/soralone-skin-cream-60ml","source":"صيدلية مصرية – الطيبي"},
  {"code":"81305","name":"soralone urea cream gel 60 ml","imageUrl":"https://taypharmacies.com/wp-content/uploads/2025/05/2025-05-26T135235.332.png","productUrl":"https://taypharmacies.com/product/999962/soralone-urea-15-cream-gel-60ml","source":"صيدلية مصرية – الطيبي"},
  {"code":"77315","name":"alejon anti dandruff shampoo 120 ml","imageUrl":"https://alejon.com/wp-content/uploads/2022/07/anti-dandruff.jpg","productUrl":"https://alejon.com/en/product/anti-dandruff-shampoo-2/","source":"رسمي – Alejon مصر"},
  {"code":"70726","name":"alejon anti hair loss shampoo 200 ml","imageUrl":"https://alejon.com/wp-content/uploads/2021/03/2-1.png","productUrl":"https://alejon.com/en/product/hair-shampoo/","source":"رسمي – Alejon مصر"},
  {"code":"83811","name":"alejon baby shampoo 200 ml","imageUrl":"https://alejon.com/wp-content/uploads/2026/08/Shampoo.webp","productUrl":"https://alejon.com/en/product/alejon-baby-anti-cradle-cap-shampoo/","source":"رسمي – Alejon مصر"},
  {"code":"75433","name":"ALEJON BI-PHASE SPRAY 200 ML","imageUrl":"https://alejon.com/wp-content/uploads/2022/12/Pi-Phase-Nw.png","productUrl":"https://alejon.com/en/product/alejon-bi-phase-spray/","source":"رسمي – Alejon مصر"},
  {"code":"80838","name":"Alejon Collagen Serum 50ml+Eye contour serum 30ml","imageUrl":"https://aldawaaegy.com/cdn/shop/files/alejon-colla-serum-eye-serum-30ml-9878695.png?v=1762438618","productUrl":"https://aldawaaegy.com/products/alejon-collagen-serum-eye-contour-serum-30ml","source":"صيدلية مصرية – الدواء (aldawaaegy.com)"},
  {"code":"75643","name":"alejon dry skin cleanser 150 ml","imageUrl":"https://alejon.com/wp-content/uploads/2022/12/Alejon-Dry-Skin-Cleanser.png","productUrl":"https://alejon.com/en/product/alejon-dry-skin-cleanser/","source":"رسمي – Alejon مصر"},
  {"code":"74592","name":"Alejon Eye Contour Serum 30 ml","imageUrl":"https://alejon.com/wp-content/uploads/2022/07/eye-serum.png","productUrl":"https://alejon.com/en/product/eye-contour-serum/","source":"رسمي – Alejon مصر"},
  {"code":"74209","name":"ALejon Facial moisturizing cream 75 gm","imageUrl":"https://alejon.com/wp-content/uploads/2022/12/Alejon-Facial-moisturizer-for-dry-skin.png","productUrl":"https://alejon.com/en/product/alejon-facial-moisturizer-for-dry-skin/","source":"رسمي – Alejon مصر"},
  {"code":"77314","name":"alejon foot cream 75 ml","imageUrl":"https://alejon.com/wp-content/uploads/2024/05/Alejon-Foot-Cream-scaled-scaled.webp","productUrl":"https://alejon.com/en/product/alejon-foot-cream/","source":"رسمي – Alejon مصر"},
  {"code":"80827","name":"Alejon hair lotion 150ml+anti hair loss shampoo","imageUrl":"https://drahmedelezaby.com/wp-content/uploads/2023/11/Maqam-ALejon-offer-hair-lotion150mlhair-shampo-200ML-1.webp","productUrl":"https://drahmedelezaby.com/product/alejon-offer-hair-lotion150mlhair-shampo/","source":"صيدلية مصرية – د. أحمد العزبي"},
  {"code":"81185","name":"alejon hair mask + hair loss shampoo 200 ml","imageUrl":"https://cdn.shopify.com/s/files/1/0438/9185/1432/files/alejon-anti-hair-loss-shampoo-200ml-hair-mask-200ml-offer-1880560.png?v=1786669208","productUrl":"https://anwar.store/products/alejon-anti-hair-loss-shampoo-200ml-hair-mask-200ml-offer","source":"صيدلية مصرية – أنور"},
  {"code":"70727","name":"alejon hair mask 200 ml","imageUrl":"https://alejon.com/wp-content/uploads/2021/06/mask.jpg","productUrl":"https://alejon.com/en/product/hair-mask-2/","source":"رسمي – Alejon مصر"},
  {"code":"80823","name":"Alejon mositurizing gel + Alejon oily skin cream","imageUrl":"https://cdn.shopify.com/s/files/1/0438/9185/1432/files/alejon-oily-skin-cream-facial-moisturizer-gel-offer-2617059.png?v=1783935787","productUrl":"https://anwar.store/products/alejon-oily-skin-cream-facial-moisturizer-gel-offer","source":"صيدلية مصرية – أنور"},
  {"code":"80568","name":"ALEJON offer SUN SCREEN PRIMER 50GM 1+1","imageUrl":"https://ashourpharmacy.com/uploads/products/drdawood-product-54422-54423-349b8ccaac.jpg","productUrl":"https://www.ashourpharmacy.com/ar/products/offer-alejon-sunscreen-primer-50gm-11","source":"صيدلية مصرية – عاشور"},
  {"code":"73113","name":"ALEJON OILY SKIN CLEANSER 200 ML","imageUrl":"https://alejon.com/wp-content/uploads/2022/07/Alejon-Oily-Cleanser.png","productUrl":"https://alejon.com/en/product/acne-cleanser-2/","source":"رسمي – Alejon مصر"},
  {"code":"80824","name":"Alejon oily skin gel 150gm","imageUrl":"https://mohieldeenpharmacy.com/web/image/product.template/1831/image_1024?unique=01275be","productUrl":"https://mohieldeenpharmacy.com/shop/alejon-oily-skin-gel-cleanser-150-gm-1831","source":"صيدلية مصرية – محيي الدين"},
  {"code":"78464","name":"Alejon Post Laser Cream 75 gm","imageUrl":"https://alejon.com/wp-content/uploads/2024/07/Alejon-Post-Laser-Cream.png","productUrl":"https://alejon.com/en/product/alejon-post-laser-cream/","source":"رسمي – Alejon مصر"},
  {"code":"80572","name":"ALEJON ROLL ON (MIDNIGHT+CHAMPION)","imageUrl":"https://mohieldeenpharmacy.com/web/image/product.template/1836/image_1024?unique=0176de8","productUrl":"https://mohieldeenpharmacy.com/shop/alejon-roll-on-midnight-champion-1836","source":"صيدلية مصرية – محيي الدين"},
  {"code":"74357","name":"Alejon Sun Screen Gel  SPF +50 75 ml","imageUrl":"https://alejon.com/wp-content/uploads/2022/07/1-10.png","productUrl":"https://alejon.com/en/product/sunscreen-gel/","source":"رسمي – Alejon مصر"},
  {"code":"80317","name":"ALEJON SUN SCREEN PRIMER 50GM","imageUrl":"https://alejon.com/wp-content/uploads/2023/11/03-scaled.png","productUrl":"https://alejon.com/en/product/alejon-sunscreen-primer/","source":"رسمي – Alejon مصر"},
  {"code":"73328","name":"Alejon Sun Screen Spray + Sun Screen Spray Offer","imageUrl":"https://ashourpharmacy.com/uploads/products/drdawood-product-54425-54426-a1fa754eef.jpg","productUrl":"https://www.ashourpharmacy.com/ar/products/offer-alejon-sunscreen-spray-200ml-11","source":"صيدلية مصرية – عاشور"},
  {"code":"78216","name":"alejon sun screen spray spf +50 25% extra","imageUrl":"https://alejon.com/wp-content/uploads/2022/07/Cream.png","productUrl":"https://alejon.com/en/product/sunscreen-spray/","source":"رسمي – Alejon مصر"},
  {"code":"70978","name":"ALEJON SUNSCREEN cream 75 ML","imageUrl":"https://alejon.com/wp-content/uploads/2022/07/SUN.jpg","productUrl":"https://alejon.com/en/product/sunscreen-cream/","source":"رسمي – Alejon مصر"},
  {"code":"73115","name":"ALEJON TONER 200 ML","imageUrl":"https://alejon.com/wp-content/uploads/2022/03/toner.jpg","productUrl":"https://alejon.com/en/product/alejon-toner/","source":"رسمي – Alejon مصر"},
  {"code":"74210","name":"ALejon UREA CREAM 200 GM","imageUrl":"https://alejon.com/wp-content/uploads/2023/07/Urea-Cream-new.png","productUrl":"https://alejon.com/en/product/alejon-urea-cream-10-200ml/","source":"رسمي – Alejon مصر"},
  {"code":"70742","name":"Alejon whitening body milk 200 ml","imageUrl":"https://alejon.com/wp-content/uploads/2022/07/1-12.png","productUrl":"https://alejon.com/en/product/whitening-body-milk-2/","source":"رسمي – Alejon مصر"},
  {"code":"79999","name":"alejon whitening cleanser foam 200ml","imageUrl":"https://alejon.com/wp-content/uploads/2022/07/1-11.png","productUrl":"https://alejon.com/en/product/whitening-skin-cleanser/","source":"رسمي – Alejon مصر"},
  {"code":"73681","name":"alejon whitening cream 50 ml","imageUrl":"https://alejon.com/wp-content/uploads/2022/07/whitining-cream.png","productUrl":"https://alejon.com/en/product/whitening-cream-2/","source":"رسمي – Alejon مصر"},
  {"code":"80636","name":"Infinity bunny vita d drop","imageUrl":"https://cdn.shopify.com/s/files/1/0773/3742/8252/files/Bunny_Vita_Vitamin_D_Drops.webp?v=1794149030","productUrl":"https://infinityclinicpharma.com/products/bunny-vita-vitamin-d-drops-15ml","source":"رسمي – Infinity Clinic Pharma مصر"},
  {"code":"82705","name":"INFINITY CICA CREAM","imageUrl":"https://cdn.shopify.com/s/files/1/0773/3742/8252/files/infinity_Cica_Repair_Cream.webp?v=1784735993","productUrl":"https://infinityclinicpharma.com/products/infinity-cica-repair-cream","source":"رسمي – Infinity Clinic Pharma مصر"},
  {"code":"78250","name":"INFINITY CREAM GEL WHITENING 50 ML","imageUrl":"https://cdn.shopify.com/s/files/1/0773/3742/8252/files/spanish_labs-21.jpg?v=1724074993","productUrl":"https://infinityclinicpharma.com/products/infinity-whitening-cream-gel","source":"رسمي – Infinity Clinic Pharma مصر"},
  {"code":"78413","name":"INFINITY DAILY MOISTURIZING CREAM 50 ML","imageUrl":"https://cdn.shopify.com/s/files/1/0773/3742/8252/files/infinity_acne_daily_moisturizing_cream.jpg?v=1784731491","productUrl":"https://infinityclinicpharma.com/products/infinity-daily-moisturizing-cream","source":"رسمي – Infinity Clinic Pharma مصر"},
  {"code":"73522","name":"INFINITY Dandel Cream 100gm","imageUrl":"https://cdn.shopify.com/s/files/1/0773/3742/8252/files/Dandel_Cream.webp?v=1790517496","productUrl":"https://infinityclinicpharma.com/products/dandel-cream","source":"رسمي – Infinity Clinic Pharma مصر"},
  {"code":"64075","name":"INFINITY dandel shampoo 250ml","imageUrl":"https://emadpharmacy.com/cdn/shop/files/spanish_labs-76.jpg?v=1760565229","productUrl":"https://emadpharmacy.com/products/infinity-dandel-shampoo","source":"صيدلية مصرية – عماد نجيب"},
  {"code":"78411","name":"INFINITY FACIAL CARE INSTA GLOW 150 ML OFFER 1+1","imageUrl":"https://cdn.shopify.com/s/files/1/0971/1819/1918/files/Cleansers_Promo-02_1.jpg?v=1767539907","productUrl":"https://infinity-clinic-pharma-pharmacy.myshopify.com/products/facial-care-insta-glow-facial-wash-promopack-1-1","source":"رسمي – متجر صيدليات Infinity Clinic Pharma"},
  {"code":"72523","name":"INFINITY GEL SUNBLOCK SPF +50 1+1 FREE","imageUrl":"https://cdn.shopify.com/s/files/1/0971/1819/1918/files/spanish_labs-49.jpg?v=1767539924","productUrl":"https://infinity-clinic-pharma-pharmacy.myshopify.com/products/infinity-care-hydro-boost-gel-spf50-promopack","source":"رسمي – متجر صيدليات Infinity Clinic Pharma"},
  {"code":"73674","name":"Infinity Hyalo Collagen 2% Cream 50 gm","imageUrl":"https://cdn.shopify.com/s/files/1/0773/3742/8252/files/infinity_hyalu_collagen_cream.jpg?v=1787499552","productUrl":"https://infinityclinicpharma.com/products/66337","source":"رسمي – Infinity Clinic Pharma مصر"},
  {"code":"73676","name":"Infinity Hyalo Collagen 2% Serum 30 ml","imageUrl":"https://cdn.shopify.com/s/files/1/0773/3742/8252/files/spanish_labs-23.jpg?v=1724074031","productUrl":"https://infinityclinicpharma.com/products/hyalu-collagen-serum","source":"رسمي – Infinity Clinic Pharma مصر"},
  {"code":"73673","name":"Infinity Hyalo Collagen Cleansing Foam 200 ml","imageUrl":"https://cdn.shopify.com/s/files/1/0773/3742/8252/files/Hyalu_Collagen_Cleansing_Foam_with_brush.webp?v=1787500453","productUrl":"https://infinityclinicpharma.com/products/haylu-collagen-cleansing-foam-2","source":"رسمي – Infinity Clinic Pharma مصر"},
  {"code":"79103","name":"INFINITY INTENSE SPOT 30ML","imageUrl":"https://cdn.shopify.com/s/files/1/0773/3742/8252/files/infinity_intense_spot_cream.webp?v=1787501478","productUrl":"https://infinityclinicpharma.com/products/infinity-intense-spot-cream","source":"رسمي – Infinity Clinic Pharma مصر"},
  {"code":"84053","name":"INFINITY IRON COMPLEX 60 PIECES","imageUrl":"https://cdn.shopify.com/s/files/1/0773/3742/8252/files/IMG_4379.png?v=1789558046","productUrl":"https://infinityclinicpharma.com/products/iron-complex-60-gummies","source":"رسمي – Infinity Clinic Pharma مصر"},
  {"code":"72522","name":"INFINITY LOTION SPF +50 SUNBLOCK 1+1 FREE","imageUrl":"https://seha-app.net/cdn/shop/files/13.png?v=1777474313","productUrl":"https://seha-app.net/products/%D8%A7%D9%86%D9%81%D9%8A%D9%86%D9%8A%D8%AA%D9%8A-%D9%84%D9%88%D8%B4%D9%86-%D8%B5%D9%86-%D8%B3%D9%83%D8%B1%D9%8A%D9%86-60-%D9%85%D9%84-1-1","source":"صيدلية مصرية – Seha App"},
  {"code":"72521","name":"INFINITY MIST SPRAY SUNBLOCK 1+1 FREE","imageUrl":"https://cdn.shopify.com/s/files/1/0971/1819/1918/files/spanish_labs-57.jpg?v=1767539921","productUrl":"https://infinity-clinic-pharma-pharmacy.myshopify.com/products/infinity-care-sunscreen-mist-spf50-promopack","source":"رسمي – متجر صيدليات Infinity Clinic Pharma"},
  {"code":"82393","name":"INFINITY MOBIEASE MASSAGE GEL 60 GM","imageUrl":"https://cdn.shopify.com/s/files/1/0773/3742/8252/files/Untitled-1_e4bbf3be-d6b2-43b9-a445-96b4c9099ffe.png?v=1736689595","productUrl":"https://infinityclinicpharma.com/products/mobiease-message-gel","source":"رسمي – Infinity Clinic Pharma مصر"},
  {"code":"68466","name":"Infinity Moisturizing Cream 120 ml","imageUrl":"https://cdn.shopify.com/s/files/1/0773/3742/8252/files/infinity_moisturizing_cream.webp?v=1788100063","productUrl":"https://infinityclinicpharma.com/products/infinity-moisturizing-cream","source":"رسمي – Infinity Clinic Pharma مصر"},
  {"code":"74778","name":"infinity retinol eye cream 30g","imageUrl":"https://cdn.shopify.com/s/files/1/0773/3742/8252/files/spanish_labs-94_33022b76-2fc2-42a9-b048-f9b51a1c2327.jpg?v=1724070676","productUrl":"https://infinityclinicpharma.com/products/retinol-eye-cream","source":"رسمي – Infinity Clinic Pharma مصر"},
  {"code":"73214","name":"INFINITY ROLL ON VITAMIN C 80ML1+1","imageUrl":"https://cdn.shopify.com/s/files/1/0971/1819/1918/files/spanish_labs-44.jpg?v=1767539919","productUrl":"https://infinity-clinic-pharma-pharmacy.myshopify.com/products/infinity-vitamin-c-roll-on-extra-whitening-deodorant-promopack","source":"رسمي – متجر صيدليات Infinity Clinic Pharma"},
  {"code":"70494","name":"infinity soothing moisturizing gel 120 ml","imageUrl":"https://cdn.shopify.com/s/files/1/0438/9185/1432/files/infinity-soothing-moisturizing-gel-120-ml-1514682.jpg?v=1789428786","productUrl":"https://anwar.store/products/infinity-soothing-moisturizing-gel-120-ml","source":"صيدلية مصرية – أنور"},
  {"code":"65898","name":"INFINITY treato serum 120 ml old","imageUrl":"https://cdn.shopify.com/s/files/1/0971/1819/1918/files/spanish_labs-33.jpg?v=1767539998","productUrl":"https://infinity-clinic-pharma-pharmacy.myshopify.com/products/treato-serum-spf-30","source":"رسمي – متجر صيدليات Infinity Clinic Pharma"},
  {"code":"81429","name":"infinity treato serum 80 ml","imageUrl":"https://cdn.shopify.com/s/files/1/0438/9185/1432/files/infinity-treato-serum-hair-protection-spf30-80ml-7140023.jpg?v=1796482385","productUrl":"https://anwar.store/products/infinity-treato-serum-hair-protection-spf30-80ml","source":"صيدلية مصرية – أنور"},
  {"code":"81456","name":"infinity valudal offer 1+1","imageUrl":"https://elshamypharmacies.com/show_file/562017663152526947d4f46aa0b.webp/products","productUrl":"https://elshamypharmacies.com/product-details/aalk-fytamyn-d3-mn-anfynyty-falodal-11","source":"صيدلية مصرية – الشامي"},
  {"code":"79249","name":"INFINITY WHITENING  CLEANSING FOAM 200ML","imageUrl":"https://cdn.shopify.com/s/files/1/0971/1819/1918/files/Whitening-01.jpg?v=1767539941","productUrl":"https://infinity-clinic-pharma-pharmacy.myshopify.com/products/infinity-whitening-cleansing-foam","source":"رسمي – متجر صيدليات Infinity Clinic Pharma"},
  {"code":"78095","name":"infinity whitening sun screen lotion spf+50 50 ml","imageUrl":"https://cdn.shopify.com/s/files/1/0971/1819/1918/files/Infinity_Spanish_Labs_product_shoot_2406246351_d8748384-fefd-49d6-9e34-be2801bbba3d.png?v=1767539927","productUrl":"https://infinity-clinic-pharma-pharmacy.myshopify.com/products/infinity-whitening-sunscreen-spf50","source":"رسمي – متجر صيدليات Infinity Clinic Pharma"},
  {"code":"80766","name":"infinty calcima plus 30 piece","imageUrl":"https://cdn.shopify.com/s/files/1/0971/1819/1918/files/calcima-Plus-Final.png?v=1767540012","productUrl":"https://infinity-clinic-pharma-pharmacy.myshopify.com/products/calcima-for-vitamin-d-calcium-deficiency","source":"رسمي – متجر صيدليات Infinity Clinic Pharma"},
  {"code":"74774","name":"infinty roll on berry 80ml 1+1","imageUrl":"https://cdn.shopify.com/s/files/1/0971/1819/1918/files/spanish_labs-88.jpg?v=1767539947","productUrl":"https://infinity-clinic-pharma-pharmacy.myshopify.com/products/illuminating-brightening-roll-on-berry-scent-promo-pack","source":"رسمي – متجر صيدليات Infinity Clinic Pharma"},
  {"code":"74775","name":"infinty roll on ocean breeze 80ml 1+1","imageUrl":"https://cdn.shopify.com/s/files/1/0971/1819/1918/files/Infinity_Spanish_Labs_product_shoot_2406246373.png?v=1767539946","productUrl":"https://infinity-clinic-pharma-pharmacy.myshopify.com/products/brightening-illuminating-roll-on-ocean-breeze-scent-promo-pack","source":"رسمي – متجر صيدليات Infinity Clinic Pharma"},
  {"code":"74777","name":"infinty roll on oud scent 80ml 1+1","imageUrl":"https://cdn.shopify.com/s/files/1/0971/1819/1918/files/spanish_labs-45.jpg?v=1767539945","productUrl":"https://infinity-clinic-pharma-pharmacy.myshopify.com/products/illuminating-brightening-roll-on-oud-scent-promo-pack","source":"رسمي – متجر صيدليات Infinity Clinic Pharma"},
  {"code":"74776","name":"infinty roll onherbal scent 80ml 1+1","imageUrl":"https://cdn.shopify.com/s/files/1/0971/1819/1918/files/spanish_labs-77.jpg?v=1767539950","productUrl":"https://infinity-clinic-pharma-pharmacy.myshopify.com/products/soothing-moisturizing-roll-on-herbal-scent-promo-pack","source":"رسمي – متجر صيدليات Infinity Clinic Pharma"},
  {"code":"84146","name":"ARGENTO CLEAR  FACE CLEANSER 200 ML","imageUrl":"https://cdn.shopify.com/s/files/1/0638/2141/4513/files/argento-clear-200-mlargento-clear-200-mlmy-store101ar0501clear-4404231.png?v=1782206828","productUrl":"https://www.alba-egypt.com/en/products/clear-face-wash-for-oily-and-mixed-skin-200-ml","source":"رسمي – Alba Pharma مصر"},
  {"code":"67519","name":"argento night cream 30gm","imageUrl":"https://dkud4u09qff41.cloudfront.net/Products/d0735f60-5d6c-4c6f-aae8-297aa214677f.jpeg","productUrl":"https://www.vezeeta.com/en-eg/pharmacy/argento-night-cream-30-gm","source":"صيدلية مصرية – Vezeeta"},
  {"code":"70503","name":"argento niht cream 60 gm  1+1","imageUrl":"https://cdn.shopify.com/s/files/1/0638/2141/4513/files/offer-argento-night-cream-11offer-argento-night-cream-11my-store102ar0103night-cream-60-7212547.png?v=1782206659","productUrl":"https://www.alba-egypt.com/en/products/argento-night-cream-copy","source":"رسمي – Alba Pharma مصر"},
  {"code":"75142","name":"Azha C Serum 1+1 Offer","imageUrl":"https://cdn.shopify.com/s/files/1/0638/2141/4513/files/offer-azha-c-serum-11-offer-azha-c-serum-11-my-store102az0402azhac-serum-9831987.png?v=1782206658","productUrl":"https://www.alba-egypt.com/en/products/azha-c-serum-copy","source":"رسمي – Alba Pharma مصر"},
  {"code":"72074","name":"AZHA LIGHTENING CREAM SPF +20","imageUrl":"https://cdn.shopify.com/s/files/1/0638/2141/4513/files/azha-whitening-creamazha-whitening-creammy-store102az0101azhawhetingcream60gram-4918879.png?v=1782206781","productUrl":"https://www.alba-egypt.com/en/products/azha-whitening-cream","source":"رسمي – Alba Pharma مصر"},
  {"code":"81819","name":"Azha miceller water offer 1+1","imageUrl":"https://cdn.shopify.com/s/files/1/0638/2141/4513/files/offer-azha-micellar-water-11offer-azha-micellar-water-11my-store102az0602micellar-water-200-9135742.png?v=1782206601","productUrl":"https://www.alba-egypt.com/en/products/azha-micellar-water-copy","source":"رسمي – Alba Pharma مصر"},
  {"code":"77152","name":"azha whitening body lotion 100 ml 1+1 offer","imageUrl":"https://cdn.shopify.com/s/files/1/0638/2141/4513/files/offer-azha-body-lotion-11-offer-azha-body-lotion-11-my-store101az0202body-lotion-100-484a501c-2509-4ad8-91b5-74950b891998-9183132.png?v=1782206657","productUrl":"https://www.alba-egypt.com/en/products/azha-body-lotion-copy","source":"رسمي – Alba Pharma مصر"},
  {"code":"71392","name":"Azha whitening cream spf 20 OFFER1+1","imageUrl":"https://cdn.shopify.com/s/files/1/0638/2141/4513/files/offer-azha-whitening-cream-60-gm-11-offer-azha-whitening-cream-60-gm-11-my-store102az0110azha-cream-60-4235153.png?v=1782206658","productUrl":"https://www.alba-egypt.com/en/products/azha-whitening-cream-copy","source":"رسمي – Alba Pharma مصر"},
  {"code":"69578","name":"Beesline 4 in 1 whitening cleanser 150 ml","imageUrl":"https://beesline.com/cdn/shop/files/4in1_whitening_cleanser.webp?v=1769001893","productUrl":"https://beesline.com/en-eg/products/4in1-cleanser","source":"رسمي – Beesline مصر"},
  {"code":"76195","name":"beesline facial toner200ml","imageUrl":"https://beesline.com/cdn/shop/files/instant_bright_facial_toner.webp?v=1769001990","productUrl":"https://beesline.com/en-eg/products/instant-bright-toner","source":"رسمي – Beesline مصر"},
  {"code":"76194","name":"beesline glow serum30ml","imageUrl":"https://beesline.com/cdn/shop/files/instant_bright_glow_serum.webp?v=1769001984","productUrl":"https://beesline.com/en-eg/products/instant-bright-glow-serum.html","source":"رسمي – Beesline مصر"}
];

const byCode = new Map(verifiedProductImages.map((item) => [item.code, item]));
const approvedHosts = new Set([
  "aldawaaegy.com",
  "alejon.com",
  "alfouadpharmacies.com",
  "ashourpharmacy.com",
  "balbaapharmacies.com",
  "beesline.com",
  "cdn.shopify.com",
  "dkud4u09qff41.cloudfront.net",
  "drahmedelezaby.com",
  "e-majestic.com",
  "eg.sohaticare.com",
  "elshamypharmacies.com",
  "emadpharmacy.com",
  "images-1.eucerin.com",
  "mohieldeenpharmacy.com",
  "seha-app.net",
  "taypharmacies.com",
  "twistandgo.net",
  "www.bloompharmacy.com",
  "www.cerave.eg",
  "www.isispharma.co",
  "www.isispharma.com"
]);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export function getVerifiedProductImage(code: string): VerifiedProductImage | undefined {
  if (!/^\\d{2,12}$/.test(code)) return undefined;
  const entry = byCode.get(code);
  if (!entry) return undefined;
  try {
    const url = new URL(entry.imageUrl);
    if (url.protocol !== 'https:' || !approvedHosts.has(url.hostname)) return undefined;
  } catch {
    return undefined;
  }
  return entry;
}

export async function fetchVerifiedProductImage(
  code: string,
  request: typeof fetch = fetch
): Promise<File> {
  const entry = getVerifiedProductImage(code);
  if (!entry) throw new Error('No approved product image');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await request(entry.imageUrl, {
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'force-cache',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error('Product image request failed');
    const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!/^image\\/(?:png|jpe?g|webp)$/.test(contentType)) throw new Error('Unsupported image type');
    const length = Number(response.headers.get('content-length'));
    if (Number.isFinite(length) && length > MAX_IMAGE_BYTES) throw new Error('Product image too large');
    const blob = await response.blob();
    if (!blob.size || blob.size > MAX_IMAGE_BYTES) throw new Error('Product image too large');
    const type = contentType === 'image/jpg' ? 'image/jpeg' : contentType;
    const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
    return new File([blob], code + '.' + ext, { type });
  } finally {
    clearTimeout(timeout);
  }
}
