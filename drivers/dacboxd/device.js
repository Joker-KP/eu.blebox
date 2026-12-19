'use strict';

const BleBoxDevice = require('../../lib/bleboxdevice.js');

class dacBoxDDevice extends BleBoxDevice {

  async onBleBoxInit() {
    this.previousDimLevel1 = 1;
    this.previousDimLevel2 = 1;

    this.registerCapabilityListener('onoff.channel1', async (value) => {
      await this.setChannelOnOff(0, value);
    });
    this.registerCapabilityListener('onoff.channel2', async (value) => {
      await this.setChannelOnOff(1, value);
    });
    this.registerCapabilityListener('dim.channel1', async (value) => {
      await this.setChannelDim(0, value);
    });
    this.registerCapabilityListener('dim.channel2', async (value) => {
      await this.setChannelDim(1, value);
    });
  }

  async pollBleBox() {
    await this.bbApi.wLightBoxGetState(this.getSetting('address'), this.getSetting('apiLevel'))
      .then(async (result) => {
        const hex = result.rgbw.desiredColor;
        // 2 channels, 2 hex chars each: AABB
        const levels = [
          Math.round((parseInt(hex.substring(0, 2), 16) / 255) * 100) / 100,
          Math.round((parseInt(hex.substring(2, 4), 16) / 255) * 100) / 100,
        ];

        if (levels[0] > 0) this.previousDimLevel1 = levels[0];
        if (levels[1] > 0) this.previousDimLevel2 = levels[1];

        for (let channel = 0; channel < 2; channel++) {
          const level = levels[channel];
          const on = level > 0;
          const dimCap = channel === 0 ? 'dim.channel1' : 'dim.channel2';
          const onCap = channel === 0 ? 'onoff.channel1' : 'onoff.channel2';

          const prevLevel = this.getCapabilityValue(dimCap);
          const prevOn = this.getCapabilityValue(onCap);

          if (level !== prevLevel) {
            await this.setCapabilityValue(dimCap, level).catch((err) => this.log(err));
            if (typeof prevLevel === 'number') await this._fireDimTrigger(channel, level);
          }
          if (on !== prevOn) {
            await this.setCapabilityValue(onCap, on).catch((err) => this.log(err));
            if (typeof prevOn === 'boolean') await this._fireOnOffTrigger(channel, on);
          }
        }
      })
      .catch((error) => this.log(error));
  }

  // Flow action entry points. triggerCapabilityListener updates the capability
  // value (UI stays in sync) and invokes the registered listener that pushes
  // the new state to the device.
  async flowSetChannelOnOff(channel, value) {
    const cap = channel === 0 ? 'onoff.channel1' : 'onoff.channel2';
    await this.triggerCapabilityListener(cap, value);
  }

  async flowSetChannelDim(channel, value) {
    const cap = channel === 0 ? 'dim.channel1' : 'dim.channel2';
    await this.triggerCapabilityListener(cap, value);
  }

  async _fireOnOffTrigger(channel, isOn) {
    const cardId = isOn ? 'dacboxd_turned_on' : 'dacboxd_turned_off';
    await this.homey.flow.getDeviceTriggerCard(cardId)
      .trigger(this, {}, { channel: String(channel) })
      .catch((err) => this.log(err));
  }

  async _fireDimTrigger(channel, level) {
    await this.homey.flow.getDeviceTriggerCard('dacboxd_dim_changed')
      .trigger(this, { brightness: level }, { channel: String(channel) })
      .catch((err) => this.log(err));
  }

  async setChannelOnOff(channel, value) {
    if (value) {
      const prevLevel = channel === 0 ? this.previousDimLevel1 : this.previousDimLevel2;
      const hexVal = this.toHex(Math.round(prevLevel * 255));
      await this.sendChannelState(channel, hexVal);
    } else {
      await this.sendChannelState(channel, '00');
    }
  }

  async setChannelDim(channel, value) {
    const hexVal = this.toHex(Math.round(value * 255));
    await this.sendChannelState(channel, hexVal);
  }

  async sendChannelState(channel, hexValue) {
    // Read current state to preserve the other channel
    try {
      const result = await this.bbApi.wLightBoxGetState(this.getSetting('address'), this.getSetting('apiLevel'));
      const hex = result.rgbw.desiredColor;
      const ch1 = channel === 0 ? hexValue : hex.substring(0, 2);
      const ch2 = channel === 1 ? hexValue : hex.substring(2, 4);
      await this.bbApi.wLightBoxSetState(this.getSetting('address'), ch1 + ch2);
    } catch (error) {
      this.log(error);
    }
  }

  toHex(value) {
    const hex = value.toString(16);
    return hex.length < 2 ? `0${hex}` : hex;
  }
}

module.exports = dacBoxDDevice;
