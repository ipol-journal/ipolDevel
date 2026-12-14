var VRImage;
var csrftoken = getCookie('csrftoken');
var blobImage;
var template_id = getParameterByName('template_id');
var template_name = getParameterByName('template_name');
var demo_id = getParameterByName('demo_id');
let files = new Map();
let vrs = new Map();

$(document).ready(function() {
	let isUploading = false;
	const addBtn = document.querySelector('#add-blobs-btn');
	const progressContainer = document.getElementById('upload-progress-container');
	const progressBar = document.getElementById('upload-progress');
	const progressLabel = document.getElementById('upload-progress-label');

	function exceedsMaxBlobSize(file) {
		const maxMb = Number(window.MAX_BLOB_SIZE_MB || 0);
		if (maxMb > 0 && file.size > maxMb * 1024 * 1024) {
			const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
			cp2Toast(`"${file.name}" (${sizeMb} MB) exceeds the maximum allowed size of ${maxMb} MB.`, { type: 'error' });
			return true;
		}
		return false;
	}

	function handleFileSelect(event) {
		event.stopPropagation();
		event.preventDefault();
		if (isUploading) {
			return;
		}
		
		let blobs = event.dataTransfer?.files || [...document.querySelector("#upload-input").files];
		let validBlobs = [...blobs].filter(file => !exceedsMaxBlobSize(file));
		if (validBlobs.length === 0) {
			return;
		}

		addBtn.disabled = false;

		validBlobs.forEach((file, i) => {
			let reader = new FileReader();
			let filename = file.name.substring(0, file.name.lastIndexOf("."))
			reader.onload = (file) => {
				let uploadList = document.getElementById("upload-list");
				let nBlobs = uploadList.childElementCount;

				let uploadItem = document.createElement("div");
				uploadItem.classList.add("upload-item");
				uploadItem.id = `upload-item-${nBlobs}`;
				
				let details = document.createElement("div");
				details.classList.add("details");
				uploadItem.appendChild(details);
				
				let titleInput = document.createElement("input");
				titleInput.type = "text";
				titleInput.value = filename;
				titleInput.classList.add("title");
				titleInput.placeholder = "Title";
				details.appendChild(titleInput);
				
				let blobsetInput = document.createElement("input");
				blobsetInput.type = "text";
				blobsetInput.classList.add("set");
				blobsetInput.placeholder = "Set";
				details.appendChild(blobsetInput);
				
				let position = document.createElement("input");
				position.type = "number";
				position.classList.add("position");
				position.placeholder = "Position in set";
				details.appendChild(position);
				
				let creditInput = document.createElement("input");
				creditInput.type = "text";
				creditInput.classList.add("credit");
				creditInput.placeholder = "Credit";
				details.appendChild(creditInput);
				
				let vrInput = document.createElement("div");
				vrInput.id = nBlobs;
				vrInput.classList.add("vr-input");

				let preview = document.createElement("img");
				preview.classList.add("preview");
				preview.setAttribute("onError", "setBrokenImage(this)");
				preview.src = reader.result;
				uploadItem.appendChild(preview);
				
				let vrText = document.createElement("p");
				vrText.id = `vr-text-${nBlobs}`;
				vrText.classList.add = 'vr-text';
				vrText.textContent = 'Drop your Visual representation here';
				vrInput.append(vrText);
				
				let clearBtn = document.createElement("button");
				clearBtn.textContent = 'Clear';
				clearBtn.setAttribute('data-id', nBlobs);
				clearBtn.classList.add('di-none');
				clearBtn.addEventListener("click", clearPreview, false);
				vrInput.appendChild(clearBtn);
				
				uploadItem.appendChild(vrInput);
				vrInput.addEventListener("dragover", handleDragOver, false);
				vrInput.addEventListener("drop", handleVRSelected, false);

				uploadList.appendChild(uploadItem);
			}

			reader.readAsDataURL(file);
			files.set(files.size, file)
		})

	}
	
	function setUploadingState(uploading) {
		isUploading = uploading;
		addBtn.disabled = uploading;
		addBtn.textContent = uploading ? 'Uploading...' : 'Upload';
		uploadButton.disabled = uploading;
		if (progressContainer) {
			progressContainer.hidden = !uploading;
		}
	}

	function uploadBlobs() {
		if (isUploading) {
			return;
		}
		let blobs = document.querySelectorAll('#upload-list > div');
		if (blobs.length === 0) {
			return;
		}

		setUploadingState(true);
		const totalCount = blobs.length;
		const loadedBytes = new Array(totalCount).fill(0);
		const totalBytes = Array.from(blobs, (_, i) => {
			const mainSize = files.get(i)?.size || 0;
			const vrSize = vrs.get(i)?.size || 0;
			return mainSize + vrSize;
		});
		let completedCount = 0;

		function updateProgress() {
			if (!progressBar || !progressLabel) {
				return;
			}
			const sumLoaded = loadedBytes.reduce((a, b) => a + b, 0);
			const sumTotal = totalBytes.reduce((a, b) => a + b, 0);
			const percent = sumTotal > 0 ? Math.min(100, Math.round((sumLoaded / sumTotal) * 100)) : 0;

			if (percent >= 100 && completedCount < totalCount) {
				progressBar.removeAttribute('value');
				progressLabel.textContent = `Processing on server (${completedCount} / ${totalCount})...`;
			} else {
				progressBar.value = percent;
				progressLabel.textContent = `Uploading ${percent}% (${completedCount} / ${totalCount})...`;
			}
		}

		updateProgress();

		let blobUploads = [];
		blobs.forEach((blob, i) => {
			blobUploads[i] = sendBlobs(blob, i, (loaded, total) => {
				loadedBytes[i] = loaded;
				if (total > 0) {
					totalBytes[i] = total;
				}
				updateProgress();
			}).finally(() => {
				completedCount += 1;
				updateProgress();
			});
		});

		Promise.allSettled(blobUploads)
			.then(results => {
				const failed = results.filter(r => r.status === 'rejected');
				if (failed.length > 0) {
					setUploadingState(false);
					const messages = failed.map(r => r.reason?.message || 'Upload failed').join('\n');
					cp2Toast(`Failed to upload ${failed.length} blob(s):\n${messages}`, { type: 'error' });
					return;
				}
				if (progressBar && progressLabel) {
					progressBar.value = 100;
					progressLabel.textContent = 'Upload complete! Redirecting...';
				}
				if (template_id) {
					window.location.href = `showTemplate?template_id=${template_id}&template_name=${template_name}`;
				} else {
					window.location.href = `showBlobsDemo?demo_id=${demo_id}`;
				}
			})
			.catch(error => {
				setUploadingState(false);
				console.log(error);
				cp2Toast(`Upload failed: ${error.message || error}`, { type: 'error' });
			});
	}

	function sendBlobs(blob, i, onProgress) {
		const formData = new FormData();

		formData.append('csrfmiddlewaretoken', csrftoken);
		formData.append('Title', blob.querySelector('.title').value);
		formData.append('SET', blob.querySelector('.set').value);
		formData.append('PositionSet', blob.querySelector('.position').value);
		formData.append('Credit', blob.querySelector('.credit').value);
		formData.append('Blobs', files.get(i), 'asd');
		if (vrs.get(i)) {
			formData.append('VR', vrs.get(i), 'vr');
		}
		let url = '';
		let destination = '';
		let id = '';
		if (template_id) {
			url = 'createBlob/template';
			destination = 'TemplateSelection';
			id = template_id;
		} else {
			url = 'createBlob/demo';
			destination = 'demo_id';
			id = demo_id;
		}
		formData.append(destination, id);

		return new Promise((resolve, reject) => {
			const xhr = new XMLHttpRequest();
			xhr.open('POST', url, true);
			xhr.upload.addEventListener('progress', (event) => {
				if (event.lengthComputable && onProgress) {
					onProgress(event.loaded, event.total);
				}
			});
			xhr.addEventListener('load', () => {
				if (xhr.status >= 200 && xhr.status < 300) {
					resolve(xhr);
					return;
				}
				let detail = `HTTP ${xhr.status}`;
				try {
					const data = JSON.parse(xhr.responseText);
					if (data?.error) {
						detail = typeof data.error === 'string' ? data.error : JSON.stringify(data.error);
					}
				} catch (_) {}
				reject(new Error(detail));
			});
			xhr.addEventListener('error', () => reject(new Error('Network error during upload')));
			xhr.addEventListener('abort', () => reject(new Error('Upload aborted')));
			xhr.send(formData);
		});
	}

	function clearPreview(event) {
		let id = parseInt(this.getAttribute('data-id'));
		document.querySelector(`#vr-${id}`).remove();
		vrs.delete(id);
		this.classList.add('di-none');
	}
	
	function handleVRSelected(event) {
		event.stopPropagation();
		event.preventDefault();
		if (isUploading) {
			return;
		}
		
		let file = event.dataTransfer.files[0];
		if (!file || exceedsMaxBlobSize(file)) {
			return;
		}
		let index = event.currentTarget.id;
		vrs.set(parseInt(index), file);
		let reader = new FileReader();
		reader.onload = (function(theFile) {
			return function(e) {
				let imgSource = e.target.result;
				let preview = document.createElement("img");
				preview.classList.add("vr-preview-img");
				preview.id = `vr-${index}`;
				preview.src = imgSource;
				event.target.appendChild(preview);
			}
		})(file);
		
		let btn = this.querySelector('button');
		btn.classList.remove('di-none');
		
		reader.readAsDataURL(file);
	}
	
	function handleDragOver(event) {
		event.stopPropagation();
		event.preventDefault();
		event.dataTransfer.dropEffect = "copy";
	}
	
	let dropZone = document.getElementById("upload-container");
	let uploadButton = document.querySelector("#upload-input");
	addBtn.addEventListener("click", uploadBlobs, false);
	uploadButton.addEventListener("change", handleFileSelect, false);
	dropZone.addEventListener("dragover", handleDragOver, false);
	dropZone.addEventListener("drop", handleFileSelect, false);
});
