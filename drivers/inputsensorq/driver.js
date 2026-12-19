'use strict';

const BleBoxDriver_v2 = require('../../lib/bleboxdriver_v2.js');

class inputSensorQDriver extends BleBoxDriver_v2 {

  onInitAddOn() {
    this.driverName = 'inputSensorQDriver';
    this.driverType = 'multiSensor';
    this.driverProduct = ['inputSensorQ'];
    this.drivermDNSSDMethod = true;
    this.driverIPAddressMethod = true;
    this.driverActions = false;
    this.driverPolling = true;
    this.driverPollingInterval = 1000;
  }

}

module.exports = inputSensorQDriver;
