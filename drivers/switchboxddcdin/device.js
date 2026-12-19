'use strict';

const switchBoxDDINDevice = require('../switchboxddin/device');

class switchBoxDDCDINDevice extends switchBoxDDINDevice {

  getRelayCapabilities() {
    return ['onoff.relaydcdin1', 'onoff.relaydcdin2'];
  }

  getWebhookDriverId() {
    return 'switchBoxDDCDIN';
  }

}

module.exports = switchBoxDDCDINDevice;
