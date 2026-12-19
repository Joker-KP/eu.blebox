'use strict';

const BleBoxDevice = require('../../lib/bleboxdevice');

class airSensorDevice extends BleBoxDevice {

  async onBleBoxInit() {
    this._airSensorPollPhase = 'read';

    // Upgrade the existing paired device without replacing its capabilities or identity.
    if (!this.hasCapability('measure_aqi')) {
      await this.addCapability('measure_aqi');
    }

    const defaults = {};
    if (this.getSetting('use_kick') == null) defaults.use_kick = true;
    if (this.getSetting('delay_after_kick') == null) defaults.delay_after_kick = 65;
    if (Object.keys(defaults).length > 0) await this.setSettings(defaults);
  }

  async onSettings({ changedKeys }) {
    if (changedKeys.includes('use_kick')) this._airSensorPollPhase = 'read';
  }

  async pollBleBox() {
    const result = await this.bbApi.airSensorGetState(
      this.getSetting('address'), this.getSetting('apiLevel'),
    );
    if (!result || !result.air || !Array.isArray(result.air.sensors)) {
      throw new Error('Invalid airSensor state: missing sensor readings');
    }

    const capabilities = new Map([
      ['pm2.5', 'measure_pm25'],
      ['pm1', 'measure_pm1'],
      ['pm10', 'measure_pm10'],
    ]);
    for (const sensor of result.air.sensors) {
      const capability = sensor && capabilities.get(sensor.type);
      if (capability && Number.isFinite(sensor.value)) {
        await this.setCapabilityValue(capability, sensor.value);
      }
    }

    // Older firmware may omit airQualityLevel. Keep the last AQI in that case.
    if (Number.isFinite(result.air.airQualityLevel)) {
      await this.setCapabilityValue('measure_aqi', result.air.airQualityLevel);
    }
  }

  async kickAction() {
    await this.bbApi.airSensorGetKick(this.getSetting('address'));
  }

  async pollBleBoxCycle() {
    if (!this.getSetting('use_kick')) {
      this._airSensorPollPhase = 'read';
      await this.pollBleBox();
      return true;
    }

    if (this._airSensorPollPhase === 'kick') {
      await this.kickAction();
      this._airSensorPollPhase = 'readAfterKick';
      return false; // A kick is not a successful measurement for last_poll.
    }

    await this.pollBleBox();
    this._airSensorPollPhase = 'kick';
    return true;
  }

  getPollDelay() {
    const interval = super.getPollDelay();
    if (!this.getSetting('use_kick')) return interval;

    const configuredDelay = this.getSetting('delay_after_kick');
    const kickDelay = Number.isFinite(configuredDelay) && configuredDelay >= 0
      ? configuredDelay * 1000 : 65000;
    if (this._airSensorPollPhase === 'readAfterKick') return kickDelay;
    if (this._airSensorPollPhase === 'kick') {
      // Retain the fork's cadence, including the 60s fallback when P <= D.
      const beforeKick = interval - kickDelay;
      return beforeKick > 0 ? beforeKick : 60000;
    }
    return interval;
  }

}

module.exports = airSensorDevice;
