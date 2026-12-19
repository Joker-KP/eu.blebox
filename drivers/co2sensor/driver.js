'use strict';

const BleBoxDriver_v2 = require('../../lib/bleboxdriver_v2.js');

class co2SensorDriver extends BleBoxDriver_v2 {

  onInitAddOn() {
    this.driverName = 'co2SensorDriver';
    this.driverType = 'multiSensor';
    this.driverProduct = ['co2Sensor'];
    this.drivermDNSSDMethod = true;
    this.driverIPAddressMethod = true;
    this.driverActions = false;
    this.driverPolling = true;
    this.driverPollingInterval = 5000;
  }

}

module.exports = co2SensorDriver;
