// Temsili veriler; gerçek işletme ölçümü veya güncel fiyat/katsayı değildir.
export const demoNotice = "Temsili veri; gerçek işletme ölçümü değildir. Fiyatlar ve emisyon faktörleri yalnız örnek varsayımdır.";
export const annualPeriod = { kind: "year", start: "2023-01-01", end: "2023-12-31", label: "2023 yılı" };
export const monthlyPeriod = { kind: "month", start: "2025-09-01", end: "2025-09-30", label: "Eylül 2025" };
export const demoEmissionFactors = {
  electricity: { value: 0.474, unit: "tCO2/MWh", year: 2022, energyBasis: "electricity",
    source: "ETKB 2022 şebeke emisyon faktörü, dağıtıma bağlı tüketici (Task 1 kaynağı); demo varsayımı, güncelliği doğrulanmadı",
    isDemoAssumption: true },
  gas: { value: 0.20196, unit: "tCO2/MWh", year: 2006, energyBasis: "LHV",
    source: "IPCC 2006 doğal gaz varsayılan faktörü, 56,1 tCO₂/TJ (Task 1 kaynağı); demo varsayımı, güncelliği doğrulanmadı",
    isDemoAssumption: true }
};
export const turgutlu = {
  name: "Turgutlu temsili konserve tesisi",
  notice: demoNotice,
  equipment: { steam: true, hotWater: true, cooling: null, compressedAir: null },
  baseline: { period: { ...annualPeriod }, electricityKWh: 1350000, gasSm3: 815000,
    productionTon: 9200, gasLhvKWhPerSm3: 9.59 },
  condensate: {
    period: { ...annualPeriod }, steamPresent: true, reuseSuitable: true,
    flowBasis: "additional-liquid-at-receiver",
    additionalLiquidFlowKgPerHour: 1000, returnTemperatureC: 80, makeupTemperatureC: 20,
    operatingHours: 4000, boilerEfficiencyLhv: 0.9, additionalElectricityKWh: 8000,
    additionalOperatingCostTl: 10000, gasPriceTlPerSm3: 18.5,
    electricityPriceTlPerKWh: 4.2, investmentTl: 450000
  }
};
// Temsili önlem girdileri (Turgutlu örneği); gerçek ölçüm değildir. Dönem ve sistem varlığı tesis profilinden gelir.
export const turgutluMeasures = {
  compressed_air: { compressorKw: 55, unloadedPowerKw: 15, loadSeconds: 240, unloadSeconds: 360,
    pressurizedHours: 6000, targetLeakFraction: 0.1, electricityPriceTlPerKWh: 4.2, repairCostTl: 40000 },
  steam_traps: { failedOpenCount: 4, orificeMm: 3, pressureBarGauge: 7, openFraction: 0.5,
    operatingHours: 4000, makeupTemperatureC: 20, boilerEfficiencyLhv: 0.9, gasPriceTlPerSm3: 18.5, repairCostTl: 60000 },
  steam_insulation: { bareLengthM: 40, outerDiameterMm: 60.3, surfaceTemperatureC: 150, ambientTemperatureC: 20,
    emissivity: 0.9, operatingHours: 4000, insulationEfficiency: 0.9, boilerEfficiencyLhv: 0.9,
    gasPriceTlPerSm3: 18.5, investmentTl: 70000 }
};
export const menemen = {
  name: "Menemen temsili soğuk oda tesisi",
  notice: demoNotice,
  equipment: { steam: false, hotWater: true, cooling: true, compressedAir: null },
  baseline: { period: { ...monthlyPeriod }, electricityKWh: 42000, gasSm3: 0,
    productionTon: 180, gasLhvKWhPerSm3: null }
};
export const akhisar = {
  name: "Akhisar temsili zeytin işleme tesisi",
  notice: demoNotice,
  equipment: { steam: false, hotWater: true, cooling: null, compressedAir: null },
  // Ölçüm olmayan alanlar için örnek sayı uydurulmaz.
  baseline: { period: { ...annualPeriod }, electricityKWh: null, gasSm3: null,
    productionTon: null, gasLhvKWhPerSm3: null }
};
