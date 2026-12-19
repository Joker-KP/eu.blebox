'use strict';

const Homey = require('homey');

const util = require('./lib/util.js');

const BleBoxAPI = require('./lib/bleboxapi.js')

class BleBoxApp extends Homey.App {

	async onInit() {

		const dimWhiteAction = this.homey.flow.getActionCard('dim_white');
		const dimCWhiteAction = this.homey.flow.getActionCard('dim_cwhite');
		const dimWWhiteAction = this.homey.flow.getActionCard('dim_wwhite');
		const dimRedAction = this.homey.flow.getActionCard('dim_red');
		const dimGreenAction = this.homey.flow.getActionCard('dim_green');
		const dimBlueAction = this.homey.flow.getActionCard('dim_blue');
		const setChannelsAction = this.homey.flow.getActionCard('set_channels');
		const setEffectAction = this.homey.flow.getActionCard('wlightbox_set_effect');
		const moveToFavoritePosition = this.homey.flow.getActionCard('move_to_favorite_pos');

		moveToFavoritePosition.registerRunListener(async ( args, state ) => {
		await args.device.moveToFavPos();
		});

		dimWhiteAction.registerRunListener(async ( args, state ) => {
		await args.device.dimWhiteTo(args.brightness);		
		});
   
		dimWWhiteAction.registerRunListener(async ( args, state ) => {
		await args.device.dimWWhiteTo(args.brightness);		
		});
	
		dimCWhiteAction.registerRunListener(async ( args, state ) => {
		await args.device.dimCWhiteTo(args.brightness);		
		});
	   
		dimRedAction.registerRunListener(async ( args, state ) => {
		await args.device.dimRedTo(args.brightness);
		});
   
		dimGreenAction.registerRunListener(async ( args, state ) => {
		await args.device.dimGreenTo(args.brightness);
		});
   
		dimBlueAction.registerRunListener(async ( args, state ) => {
		await args.device.dimBlueTo(args.brightness);
		});
   
		setChannelsAction.registerRunListener(async ( args, state ) => {
		   await args.device.changeChannelsTo(args.red_channel, args.green_channel, args.blue_channel, args.white_channel);
		});
   
		setEffectAction.registerRunListener(async ( args, state ) => {
		   await args.device.changeEffectTo(args.effID);
		   });

		// Universal temperature condition cards for multi-sensor devices
		// (tempSensorPro / tempSensorAC / tempSensorDIN). Homey does not
		// auto-generate condition cards for sub-capabilities, so wire them here.
		for (let i = 1; i <= 4; i++) {
			this.homey.flow.getConditionCard(`measure_temperature.sensor${i}_isgreater`)
				.registerRunListener(async ( args, state ) => {
					const value = args.device.getCapabilityValue(`measure_temperature.sensor${i}`);
					return typeof value === 'number' && value > args.value;
				});
		}

		// dacBoxD flow cards. The driver uses sub-capabilities
		// (onoff.channelN / dim.channelN), for which Homey auto-generates no
		// flow cards, so the full on/off/dim set is wired manually per channel.
		// The channel dropdown arg carries the channel index ('0' or '1').
		this.homey.flow.getActionCard('dacboxd_turn_on')
			.registerRunListener(async ( args, state ) => {
				await args.device.flowSetChannelOnOff(parseInt(args.channel, 10), true);
			});
		this.homey.flow.getActionCard('dacboxd_turn_off')
			.registerRunListener(async ( args, state ) => {
				await args.device.flowSetChannelOnOff(parseInt(args.channel, 10), false);
			});
		this.homey.flow.getActionCard('dacboxd_set_dim')
			.registerRunListener(async ( args, state ) => {
				await args.device.flowSetChannelDim(parseInt(args.channel, 10), args.brightness);
			});
		this.homey.flow.getConditionCard('dacboxd_is_on')
			.registerRunListener(async ( args, state ) => {
				const cap = args.channel === '0' ? 'onoff.channel1' : 'onoff.channel2';
				return args.device.getCapabilityValue(cap) === true;
			});
		// Device triggers fire from the device poll loop with state.channel;
		// the run listener keeps only the flow whose selected channel matches.
		for (const id of ['dacboxd_turned_on', 'dacboxd_turned_off', 'dacboxd_dim_changed']) {
			this.homey.flow.getDeviceTriggerCard(id)
				.registerRunListener(async ( args, state ) => args.channel === state.channel);
		}

		// inputSensor family (inputSensorD / inputSensorQ) flow cards. Inputs are
		// sub-capabilities (alarm_generic.inputN) with no auto-generated cards.
		// The input arg is an autocomplete listing the device's inputs under
		// their wBox names; its id is the input number ('1'..'4').
		const inputAutocomplete = async ( query, args ) => {
			const q = (query || '').toLowerCase();
			return args.device.getInputList()
				.filter((input) => input.name.toLowerCase().includes(q));
		};
		this.homey.flow.getConditionCard('inputsensor_input_is_active')
			.registerRunListener(async ( args, state ) => args.device.isInputActive(args.input.id))
			.registerArgumentAutocompleteListener('input', inputAutocomplete);
		for (const id of ['inputsensor_input_activated', 'inputsensor_input_deactivated', 'inputsensor_input_changed']) {
			this.homey.flow.getDeviceTriggerCard(id)
				.registerRunListener(async ( args, state ) => args.input.id === state.input)
				.registerArgumentAutocompleteListener('input', inputAutocomplete);
		}

		// openSensor open_status cards (defined in the capability's $flow).
		// Homey fires open_status_changed itself on setCapabilityValue; the run
		// listener keeps flows whose selected state matches (or 'any').
		this.homey.flow.getDeviceTriggerCard('open_status_changed')
			.registerRunListener(async ( args, state ) => args.open_status === 'any'
				|| args.device.getCapabilityValue('open_status') === args.open_status);
		this.homey.flow.getConditionCard('open_status_is')
			.registerRunListener(async ( args, state ) => args.device.getCapabilityValue('open_status') === args.open_status);

		// co2Sensor co2_level cards (drivers/co2sensor/driver.flow.compose.json).
		// Homey fires co2_level_changed itself on setCapabilityValue.
		this.homey.flow.getDeviceTriggerCard('co2_level_changed')
			.registerRunListener(async ( args, state ) => args.co2_level === 'any'
				|| args.device.getCapabilityValue('co2_level') === args.co2_level);
		this.homey.flow.getConditionCard('co2_level_is')
			.registerRunListener(async ( args, state ) => args.device.getCapabilityValue('co2_level') === args.co2_level);
		this.homey.flow.getConditionCard('co2_level_at_least')
			.registerRunListener(async ( args, state ) => args.device.isCo2LevelAtLeast(args.co2_level));

		// tankSensor PRO conditions (drivers/tanksensorpro/driver.flow.compose.json).
		// The measure_<x>_changed triggers are fired by Homey itself.
		for (const cap of ['measure_fill_level', 'measure_liquid_height', 'measure_volume']) {
			this.homey.flow.getConditionCard(`${cap}_greater`)
				.registerRunListener(async ( args, state ) => args.device.isGreaterThan(cap, args.value));
		}

		this.log('BleBox App is running...');
	}

}

module.exports = BleBoxApp;
