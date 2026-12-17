var templates_used = [];
var csrftoken = getCookie('csrftoken');
var section = document.querySelector('section');
var demo_id = getParameterByName('demo_id');
var templateSelection;

function add_template_to_demo(selected_template) {
    $.ajax({
        data: ({
            demo_id: demo_id,
            template_id: selected_template.value,
            csrfmiddlewaretoken: csrftoken,
        }),
        url: 'showBlobsDemo/ajax_add_template_to_demo',
        type: 'POST',
        dataType: 'json',
        success: function(data) {
            if (data.status === 'OK') {
                // add_the_template();
                window.location.reload();
            } else {
                cp2Toast("Error when adding the template to this demo or any template selected", { type: 'error' });
            }
        },
    })
};

$("button.unlink-template").click(function (event) {
    event.preventDefault();
    let template_id = $(this).attr('data-template-id');
    $.ajax({
        data: ({
            demo_id: demo_id,
            template_id: template_id,
            csrfmiddlewaretoken: csrftoken,
        }),
        url: 'showBlobsDemo/ajax_remove_template_to_demo',
        type: 'POST',
        dataType: 'json',
        success: function(data, responseText, xhr) {
            if (xhr.status == 204) {
                document.location.href = `showBlobsDemo?demo_id=${demo_id}`;
            } else {
                cp2Toast("Error when deleting this template from the demo", { type: 'error' });
            }
        },
        error: () => cp2Toast("Error when trying to detach this template from demo", { type: 'error' })
    })
});

function update_edit_demo() {
    $.ajax({
        data: ({
            demoID: demo_id,
            csrfmiddlewaretoken: csrftoken,
        }),
        dataType: 'json',
        type: 'POST',
        url: 'showDemo/ajax_user_can_edit_demo',
        success: function(data) {
            if (data.can_edit === 'NO') {
                var not_allowed = document.createElement('h3');
                not_allowed.textContent = "You are not allowed to edit this demo"
                can_edit.appendChild(not_allowed);
                $('#buttonAddTemplate').remove();
                $('.buttonDelete').remove();
            }
        },
    }); 
};

$("button.remove-blob").click(async function () {
    var blobSelection = $(this).attr('name');
    var pos_set = $(this).attr('blobpos');
    if (!(await cp2Confirm("Are you sure you want to remove this blob?", { title: "Remove blob", confirmText: "Remove" }))) {
        return;
    }
    $.ajax({
        data : ({
            demo_id: demo_id,
            blob_set : blobSelection,
            pos_set : pos_set,
            csrfmiddlewaretoken: csrftoken,
        }),
        type: 'POST',
        dataType: 'json',
        url: 'removeBlob/ajax_remove_blob_from_demo',
        success: function(data) {
            if (data.status === 'OK') {
                document.location.href = `showBlobsDemo?demo_id=${demo_id}`
            } else {
                cp2Toast("Error when deleting this Blob", { type: 'error' });
            }
        },
    })
});
