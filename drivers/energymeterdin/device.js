'use strict';

const BleBoxDevice = require('../../lib/bleboxdevice.js');

// energyMeter DIN (API product "smartEnergyMeter"): API type "multiSensor".
// Sensor id 0 = all phases, ids 1..3 = phases L1..L3.
// Raw units (scales as in the BleBox blebox_uniapi library):
//   energy Wh / varh (-> kWh / kvarh), power W / var / VA, voltage 0.1 V,
//   current mA, frequency mHz.
// activePower is signed: positive = import from grid, negative = export,
// matching what Homey Energy expects from a cumulative (whole-home) meter.

// [sensor id, sensor type] -> [capability, divisor]
const TOTAL_MAP = {
  activePower: ['measure_power', 1],
  forwardActiveEnergy: ['meter_power.imported', 1000],
  reverseActiveEnergy: ['meter_power.exported', 1000],
  reactivePower: ['measure_reactive_power', 1],
  apparentPower: ['measure_apparent_power', 1],
  forwardReactiveEnergy: ['meter_reactive_energy.imported', 1000],
  reverseReactiveEnergy: ['meter_reactive_energy.exported', 1000],
  frequency: ['measure_frequency', 1000],
};
const PHASE_MAP = {
  activePower: ['measure_power.phase', 1],
  voltage: ['measure_voltage.phase', 10],
  current: ['measure_current.phase', 1000],
};
const PHASE_CAPS = ['measure_power.phase', 'measure_voltage.phase', 'measure_current.phase'];
const PHASE_CHECK_INTERVAL_MS = 10 * 60 * 1000;

class energyMeterDINDevice extends BleBoxDevice {

  async onBleBoxInit() {
    this._phaseCheckedAt = 0;
  }

  async pollBleBox() {
    await this._syncPhaseCapabilities();

    const result = await this.bbApi.multiSensorGetState(this.getSetting('address'), this.getSetting('apiLevel'));

    for (const sensor of result.multiSensor.sensors) {
      if (sensor.value === null || sensor.value === undefined) continue;

      let cap;
      let divisor;
      if (sensor.id === 0 && TOTAL_MAP[sensor.type]) {
        [cap, divisor] = TOTAL_MAP[sensor.type];
      } else if (sensor.id >= 1 && sensor.id <= 3 && PHASE_MAP[sensor.type]) {
        [cap, divisor] = PHASE_MAP[sensor.type];
        cap += sensor.id;
      } else {
        continue;
      }
      if (!this.hasCapability(cap)) continue;

      const value = sensor.value / divisor;
      if (value !== this.getCapabilityValue(cap)) {
        await this.setCapabilityValue(cap, value).catch((err) => this.log(err));
      }
    }
  }

  // The meter can be configured for 1 or 3 phases (settings.multiSensor.
  // energyMeter.phaseCount). Keep only the per-phase capabilities of the
  // phases in use. Checked at start and then every 10 minutes.
  async _syncPhaseCapabilities() {
    const now = Date.now();
    if (now - this._phaseCheckedAt < PHASE_CHECK_INTERVAL_MS) return;

    let phaseCount;
    try {
      const settings = await this.bbApi.multiSensorGetSettings(this.getSetting('address'));
      phaseCount = settings.settings.multiSensor.energyMeter.phaseCount;
    } catch (err) {
      this.log('Cannot read phaseCount:', err.message || err);
      return;
    }
    this._phaseCheckedAt = now;
    if (phaseCount !== 1 && phaseCount !== 3) return;

    for (let phase = 1; phase <= 3; phase++) {
      for (const base of PHASE_CAPS) {
        const cap = base + phase;
        if (phase <= phaseCount && !this.hasCapability(cap)) {
          await this.addCapability(cap).catch((err) => this.log(err));
          await this.setCapabilityOptions(cap, { title: { en: this._phaseTitle(base, phase) } })
            .catch((err) => this.log(err));
        } else if (phase > phaseCount && this.hasCapability(cap)) {
          await this.removeCapability(cap).catch((err) => this.log(err));
        }
      }
    }
  }

  _phaseTitle(base, phase) {
    const names = {
      'measure_power.phase': 'Power',
      'measure_voltage.phase': 'Voltage',
      'measure_current.phase': 'Current',
    };
    return `${names[base]} L${phase}`;
  }

}

module.exports = energyMeterDINDevice;
